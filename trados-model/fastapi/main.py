"""
TradOS FastAPI Risk Engine — Production Microservice
=====================================================
Deployed on Railway. Serves the trained GBDT model for pre-trade risk evaluation.

Endpoints:
    GET  /health            -> service health check
    POST /api/evaluate-risk -> Layer 1 ML score + signals + contributors
    POST /api/session/start -> hydrate session cache from Supabase
"""

import os
import json
import pickle
from datetime import datetime, timedelta
from typing import Optional, List, Dict, Any

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ── Optional: Supabase for trade history persistence ──
try:
    from supabase import create_client

    _sb_url = os.environ.get("SUPABASE_URL")
    _sb_key = os.environ.get("SUPABASE_KEY")
    SUPABASE = create_client(_sb_url, _sb_key) if _sb_url and _sb_key else None
except Exception:
    SUPABASE = None

# ────────────────────────────────────────────────────────────────────────────
# App
# ────────────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="TradOS Risk Engine",
    description="Behavioral risk evaluation for funded prop traders",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://*.vercel.app",
        "*",  # Tighten in production
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ────────────────────────────────────────────────────────────────────────────
# Model Loading
# ────────────────────────────────────────────────────────────────────────────

MODEL = None
CONFIG = None
PROP_LIMITS = {
    "daily": float(os.environ.get("DAILY_LOSS_LIMIT", 3000.0)),
    "maxdd": float(os.environ.get("MAX_DRAWDOWN_LIMIT", 10000.0)),
    "plan_max_lots": float(os.environ.get("PLAN_MAX_LOTS", 5.0)),
}


@app.on_event("startup")
def load_model():
    global MODEL, CONFIG

    model_path = os.environ.get("MODEL_PATH", "trados_model_v2.pkl")
    config_path = os.environ.get("CONFIG_PATH", "config_v2.json")

    try:
        with open(model_path, "rb") as f:
            MODEL = pickle.load(f)
        with open(config_path) as f:
            CONFIG = json.load(f)
        print(
            f"[TradOS] Model loaded: {len(CONFIG['feature_cols'])} features, "
            f"warn={CONFIG['warning_threshold']:.4f} "
            f"crit={CONFIG['critical_threshold']:.4f}"
        )
    except FileNotFoundError:
        print(
            f"[TradOS] WARNING: Model files not found at {model_path} / {config_path}. "
            f"The /api/evaluate-risk endpoint will return 503."
        )


# ────────────────────────────────────────────────────────────────────────────
# Trader Session Manager (hot cache of recent trades)
# ────────────────────────────────────────────────────────────────────────────


class TraderSessionManager:
    """Holds the last N closed trades per trader in memory for fast feature hydration."""

    def __init__(self, window: int = 50):
        self.window = window
        self._cache: Dict[str, List[dict]] = {}
        self._session_start: Dict[str, datetime] = {}

    async def start_session(self, trader_id: str) -> int:
        trades = await self._fetch(trader_id)
        self._cache[trader_id] = trades
        self._session_start[trader_id] = datetime.utcnow().replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        return len(trades)

    async def _fetch(self, trader_id: str) -> List[dict]:
        if SUPABASE is None:
            return []
        try:
            res = (
                SUPABASE.table("trades")
                .select("*")
                .eq("user_id", trader_id)
                .eq("status", "CLOSED")
                .order("closed_at", desc=True)
                .limit(self.window)
                .execute()
            )
            rows = list(reversed(res.data or []))
            for r in rows:
                r["close_time"] = datetime.fromisoformat(
                    str(r.get("closed_at", "")).replace("Z", "")
                )
                r["open_time"] = datetime.fromisoformat(
                    str(r.get("opened_at", r.get("created_at", ""))).replace("Z", "")
                )
                r["pnl"] = float(r.get("pnl", 0))
                r["lots"] = float(r.get("lot_size", 1))
                r["symbol"] = r.get("symbol", "XAUUSD")
            return rows
        except Exception as e:
            print(f"[TradOS] Supabase fetch error: {e}")
            return []

    def get(self, trader_id: str) -> List[dict]:
        return self._cache.get(trader_id, [])

    def session_start(self, trader_id: str) -> datetime:
        return self._session_start.get(
            trader_id, datetime.utcnow() - timedelta(hours=8)
        )

    def append(self, trader_id: str, trade: dict):
        self._cache.setdefault(trader_id, []).append(trade)
        self._cache[trader_id] = self._cache[trader_id][-self.window :]


SESSIONS = TraderSessionManager()


# ────────────────────────────────────────────────────────────────────────────
# Feature Hydration (live input + hot cache → 30 features)
# ────────────────────────────────────────────────────────────────────────────


def _avg(a):
    return float(np.mean(a)) if len(a) else 0.0


def _med(a):
    return float(np.median(a)) if len(a) else 0.0


def hydrate_features(trader_id: str, live: "TradeSetup") -> Dict[str, float]:
    hist = SESSIONS.get(trader_id)
    sess_start = SESSIONS.session_start(trader_id)
    now = datetime.utcnow()

    last20 = hist[-20:]
    lots_hist = [t["lots"] for t in last20]
    pnl_hist = [t["pnl"] for t in last20]

    avg_lot = _avg(lots_hist) or 1.0
    med_lot = _med(lots_hist) or 1.0
    abs_pnl_avg = _avg([abs(p) for p in pnl_hist]) or 150.0

    today = [t for t in hist if t["close_time"] >= sess_start]
    daily_pnl = sum(t["pnl"] for t in today)

    # Streaks
    L = W = 0
    for t in reversed(hist):
        if t["pnl"] < 0:
            L += 1
        else:
            break
    for t in reversed(hist):
        if t["pnl"] > 0:
            W += 1
        else:
            break

    # Gaps
    gaps = []
    for i in range(1, len(hist)):
        gap_sec = (hist[i]["open_time"] - hist[i - 1]["close_time"]).total_seconds()
        gaps.append(max(1.0, gap_sec / 60))
    avg_gap = _avg(gaps[-20:]) or 35.0
    mins_since = (
        (now - hist[-1]["close_time"]).total_seconds() / 60 if hist else 60.0
    )
    mins_since = max(0.2, mins_since)

    # Drawdown
    cum = 0.0
    peak = 0.0
    for t in hist:
        cum += t["pnl"]
        peak = max(peak, cum)
    dd = cum - peak

    sess_hours = max(0.0, (now - sess_start).total_seconds() / 3600)
    prev_pnl = hist[-1]["pnl"] if hist else 0.0
    prev_sym = hist[-1]["symbol"] if hist else live.symbol
    sym_switch = 1 if live.symbol != prev_sym else 0
    lot_vs_avg = live.lots / avg_lot
    gap_vs_avg = mins_since / avg_gap
    typical_daily = max(2.0, len(hist) / 6)

    return {
        "lot_vs_avg": lot_vs_avg,
        "lot_vs_median": live.lots / med_lot,
        "consecutive_losses": float(L),
        "consecutive_wins": float(W),
        "minutes_since_last": mins_since,
        "gap_vs_avg": gap_vs_avg,
        "trades_today": float(len(today)),
        "intensity_vs_avg": (len(today) + 1) / typical_daily,
        "daily_pnl_before": daily_pnl,
        "drawdown_from_peak": dd,
        "hour": float(now.hour),
        "is_off_hours": 1.0 if (now.hour < 7 or now.hour >= 17) else 0.0,
        "session_hours": sess_hours,
        "day_of_week": float(now.weekday()),
        "is_friday": 1.0 if now.weekday() == 4 else 0.0,
        "prev_trade_was_loss": 1.0 if prev_pnl < 0 else 0.0,
        "prev_trade_pnl_norm": prev_pnl / abs_pnl_avg,
        "weekly_pnl_norm": cum / abs_pnl_avg / 4,
        "avg_hold_ratio": 1.0 - min(0.6, L * 0.12),
        "symbol_switch": float(sym_switch),
        # Category A — breach proximity
        "account_daily_loss_pct_of_limit": (
            abs(daily_pnl) / PROP_LIMITS["daily"] if daily_pnl < 0 else 0.0
        ),
        "account_max_drawdown_pct_of_limit": abs(dd) / PROP_LIMITS["maxdd"],
        "size_vs_plan_max": live.lots / PROP_LIMITS["plan_max_lots"],
        # Category B — market context
        "instrument_volatility_zscore": live.volatility_zscore,
        "news_window_flag": float(live.near_news),
        "spread_vs_avg": live.spread_vs_avg,
        # Category C — composite proxies
        "is_revenge_candidate": (
            1.0 if (prev_pnl < 0 and lot_vs_avg > 1.5 and mins_since < 5) else 0.0
        ),
        "is_tilt_candidate": (
            1.0 if (L >= 3 and lot_vs_avg > 1.2 and gap_vs_avg < 0.5) else 0.0
        ),
        "is_fomo_candidate": (
            1.0 if (mins_since > 120 and lot_vs_avg > 1.5 and sym_switch) else 0.0
        ),
        # Category D — cognitive load
        "late_night_flag": 1.0 if (now.hour < 6 or now.hour >= 22) else 0.0,
    }


# ────────────────────────────────────────────────────────────────────────────
# Signal Extraction
# ────────────────────────────────────────────────────────────────────────────


def extract_signals(f: Dict[str, float]) -> List[Dict[str, str]]:
    out = []
    A = f["account_daily_loss_pct_of_limit"]
    D = f["account_max_drawdown_pct_of_limit"]

    if A > 0.6:
        out.append({
            "sev": "high",
            "tag": f"{A:.0%} daily limit used",
            "text": f"{A:.0%} of the daily loss limit is consumed; one more loss risks a breach.",
        })
    elif A > 0.3:
        out.append({"sev": "mid", "tag": f"{A:.0%} daily limit", "text": ""})

    if D > 0.7:
        out.append({
            "sev": "high",
            "tag": f"{D:.0%} max drawdown",
            "text": f"Account is at {D:.0%} of maximum drawdown.",
        })

    if f["size_vs_plan_max"] > 0.8:
        out.append({"sev": "mid", "tag": "near plan max size", "text": ""})

    if f["is_revenge_candidate"]:
        out.append({
            "sev": "high",
            "tag": "revenge pattern",
            "text": (
                f"Last trade lost, size up {f['lot_vs_avg']:.1f}x, "
                f"re-entry within {f['minutes_since_last']:.1f} min."
            ),
        })

    if f["is_tilt_candidate"]:
        out.append({
            "sev": "high",
            "tag": "tilt pattern",
            "text": (
                f"{int(f['consecutive_losses'])} consecutive losses with "
                f"rising size and accelerating pace."
            ),
        })

    if f["is_fomo_candidate"]:
        out.append({"sev": "mid", "tag": "FOMO pattern", "text": ""})

    if f["lot_vs_avg"] > 1.8 and not f["is_revenge_candidate"]:
        out.append({
            "sev": "high",
            "tag": f"size {f['lot_vs_avg']:.1f}x baseline",
            "text": f"Position is {f['lot_vs_avg']:.1f}x recent average size.",
        })

    if f["session_hours"] > 6:
        out.append({
            "sev": "mid",
            "tag": f"{f['session_hours']:.1f}h session",
            "text": f"{f['session_hours']:.1f} hours at the screen.",
        })

    if f["news_window_flag"]:
        out.append({"sev": "mid", "tag": "macro news window", "text": ""})

    if f["spread_vs_avg"] > 1.5:
        out.append({
            "sev": "mid",
            "tag": f"spread {f['spread_vs_avg']:.1f}x",
            "text": "",
        })

    if f["late_night_flag"]:
        out.append({"sev": "mid", "tag": "late session", "text": ""})

    return out


# ────────────────────────────────────────────────────────────────────────────
# Pydantic Schemas
# ────────────────────────────────────────────────────────────────────────────


class TradeSetup(BaseModel):
    trader_id: str = "demo"
    symbol: str = "XAUUSD"
    side: str = "BUY"
    lots: float = 1.0
    entry: Optional[float] = None
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    leverage: str = "1:100"
    volatility_zscore: float = 1.0
    spread_vs_avg: float = 1.0
    near_news: int = 0


class SessionStartRequest(BaseModel):
    trader_id: str


# ────────────────────────────────────────────────────────────────────────────
# Endpoints
# ────────────────────────────────────────────────────────────────────────────


@app.get("/health")
def health():
    return {
        "ok": True,
        "model_loaded": MODEL is not None,
        "features": len(CONFIG["feature_cols"]) if CONFIG else 0,
        "supabase": SUPABASE is not None,
        "prop_limits": PROP_LIMITS,
    }


@app.post("/api/session/start")
async def start_session(payload: SessionStartRequest):
    n = await SESSIONS.start_session(payload.trader_id)
    return {
        "trader_id": payload.trader_id,
        "trades_cached": n,
        "supabase_connected": SUPABASE is not None,
    }


@app.post("/api/evaluate-risk")
async def evaluate_risk(setup: TradeSetup):
    """Layer 1 — hydrate features from session cache and score with trained GBDT."""
    if MODEL is None or CONFIG is None:
        raise HTTPException(
            503,
            detail="Model not loaded. Ensure model_v2.pkl and config_v2.json are present.",
        )

    # Hydrate the 30-feature vector
    feats = hydrate_features(setup.trader_id, setup)

    # Build feature array in correct column order
    cols = CONFIG["feature_cols"]
    X = np.array([[feats.get(c, 0.0) for c in cols]], dtype=float)
    X = np.nan_to_num(X, nan=0.0, posinf=0.0, neginf=0.0)

    # Score
    score = float(MODEL.predict_proba(X)[0, 1])
    warn = CONFIG["warning_threshold"]
    crit = CONFIG["critical_threshold"]
    flag = "CRITICAL" if score >= crit else ("WARNING" if score >= warn else "OK")

    # Top contributors
    imp = dict(zip(cols, MODEL.feature_importances_))
    contrib = sorted(
        (
            {
                "feature": c,
                "value": round(feats.get(c, 0.0), 3),
                "contribution": round(abs(feats.get(c, 0.0)) * float(imp.get(c, 0.0)), 4),
            }
            for c in cols
        ),
        key=lambda d: d["contribution"],
        reverse=True,
    )[:6]

    return {
        "risk_score": round(score, 4),
        "flag": flag,
        "warning_threshold": round(warn, 4),
        "critical_threshold": round(crit, 4),
        "features": {k: round(v, 4) for k, v in feats.items()},
        "signals": extract_signals(feats),
        "top_contributors": contrib,
        "breach_proximity": {
            "daily_loss_pct": round(feats["account_daily_loss_pct_of_limit"], 3),
            "max_dd_pct": round(feats["account_max_drawdown_pct_of_limit"], 3),
            "size_vs_max": round(feats["size_vs_plan_max"], 3),
        },
        "behavioral_proxies": {
            "revenge": bool(feats["is_revenge_candidate"]),
            "tilt": bool(feats["is_tilt_candidate"]),
            "fomo": bool(feats["is_fomo_candidate"]),
        },
    }
