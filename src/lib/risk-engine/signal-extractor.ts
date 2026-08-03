// ============================================================================
// TradOS — Behavioral Signal Extractor
// Converts feature vector into structured, human-readable behavioral signals
// Port of main.py::extract_signals() + global_model.py::generate_llm_coaching_prompt()
// ============================================================================

import type { FeatureVector } from "./feature-hydrator";

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

export type SignalSeverity = "high" | "mid" | "low";

export interface BehavioralSignal {
  severity: SignalSeverity;
  tag: string;
  description: string;
  category: "breach" | "behavioral" | "sizing" | "fatigue" | "market" | "composite";
}

export interface BreachProximity {
  dailyLossPct: number;
  maxDdPct: number;
  sizeVsMax: number;
}

export interface BehavioralProxies {
  revenge: boolean;
  tilt: boolean;
  fomo: boolean;
}

export interface VolatilityContext {
  volZScore: number;
  nearNews: boolean;
  spreadElevated: boolean;
}

export interface SignalExtractionResult {
  signals: BehavioralSignal[];
  breachProximity: BreachProximity;
  behavioralProxies: BehavioralProxies;
  volatilityContext: VolatilityContext;
  /** Flat tag array for UI badges: ["#revenge_trading", "#fomo_candidate"] */
  flagTags: string[];
}

// ────────────────────────────────────────────────────────────────────────────
// Extractor
// ────────────────────────────────────────────────────────────────────────────

export function extractSignals(f: FeatureVector): SignalExtractionResult {
  const signals: BehavioralSignal[] = [];

  // ════════════════════════════════════════════════════
  // CATEGORY A — BREACH PROXIMITY
  // ════════════════════════════════════════════════════

  const dailyLossPct = f.account_daily_loss_pct_of_limit;
  const maxDdPct = f.account_max_drawdown_pct_of_limit;
  const sizeVsMax = f.size_vs_plan_max;

  if (dailyLossPct > 0.6) {
    signals.push({
      severity: "high",
      tag: `${Math.round(dailyLossPct * 100)}% daily limit used`,
      description: `${Math.round(dailyLossPct * 100)}% of the daily loss limit is consumed. One more loss of this size risks an account breach.`,
      category: "breach",
    });
  } else if (dailyLossPct > 0.3) {
    signals.push({
      severity: "mid",
      tag: `${Math.round(dailyLossPct * 100)}% daily limit`,
      description: `${Math.round(dailyLossPct * 100)}% of daily loss cap consumed.`,
      category: "breach",
    });
  }

  if (maxDdPct > 0.7) {
    signals.push({
      severity: "high",
      tag: `${Math.round(maxDdPct * 100)}% max drawdown`,
      description: `Account is at ${Math.round(maxDdPct * 100)}% of maximum drawdown limit. Capital preservation should be the priority.`,
      category: "breach",
    });
  } else if (maxDdPct > 0.4) {
    signals.push({
      severity: "mid",
      tag: `${Math.round(maxDdPct * 100)}% max drawdown`,
      description: `${Math.round(maxDdPct * 100)}% of max drawdown used.`,
      category: "breach",
    });
  }

  if (sizeVsMax > 0.8) {
    signals.push({
      severity: "mid",
      tag: "near plan max size",
      description: `Position at ${Math.round(sizeVsMax * 100)}% of your plan's maximum allowed lot size.`,
      category: "sizing",
    });
  }

  // ════════════════════════════════════════════════════
  // CATEGORY B — MARKET CONTEXT
  // ════════════════════════════════════════════════════

  if (f.news_window_flag) {
    signals.push({
      severity: "mid",
      tag: "macro news window",
      description:
        "Trade opened within 15 minutes of a high-impact macro event. Spreads widen and slippage increases around news releases.",
      category: "market",
    });
  }

  if (f.spread_vs_avg > 1.5) {
    signals.push({
      severity: "mid",
      tag: `spread ${f.spread_vs_avg.toFixed(1)}x`,
      description:
        "Current spread is elevated above your baseline — execution costs are higher than normal.",
      category: "market",
    });
  }

  if (f.instrument_volatility_zscore > 1.5) {
    signals.push({
      severity: "mid",
      tag: `volatility ${f.instrument_volatility_zscore.toFixed(1)}x baseline`,
      description: `Market volatility is ${f.instrument_volatility_zscore.toFixed(1)}x above baseline for this instrument. Risk per pip is amplified.`,
      category: "market",
    });
  }

  // ════════════════════════════════════════════════════
  // CATEGORY C — COMPOSITE BEHAVIORAL PROXIES
  // ════════════════════════════════════════════════════

  if (f.is_revenge_candidate) {
    signals.push({
      severity: "high",
      tag: "revenge pattern",
      description: `Last trade lost, size up ${f.lot_vs_avg.toFixed(1)}x, re-entry within ${f.minutes_since_last.toFixed(1)} min. This is a classic revenge sequence.`,
      category: "composite",
    });
  }

  if (f.is_tilt_candidate) {
    signals.push({
      severity: "high",
      tag: "tilt pattern",
      description: `${Math.floor(f.consecutive_losses)} consecutive losses with rising size and accelerating pace. The pattern compounds.`,
      category: "composite",
    });
  }

  if (f.is_fomo_candidate) {
    signals.push({
      severity: "mid",
      tag: "FOMO pattern",
      description:
        "Long gap, then a large position on a new instrument. Fear of missing out often leads to poorly sized entries.",
      category: "composite",
    });
  }

  // ════════════════════════════════════════════════════
  // SIZING & STREAKS
  // ════════════════════════════════════════════════════

  if (f.lot_vs_avg > 1.8 && !f.is_revenge_candidate) {
    signals.push({
      severity: "high",
      tag: `size ${f.lot_vs_avg.toFixed(1)}x baseline`,
      description: `Position is ${f.lot_vs_avg.toFixed(1)}x your recent average size — well above your normal risk per trade.`,
      category: "sizing",
    });
  }

  if (f.consecutive_losses >= 3 && !f.is_tilt_candidate) {
    signals.push({
      severity: "mid",
      tag: `${Math.floor(f.consecutive_losses)} loss streak`,
      description: `${Math.floor(f.consecutive_losses)} consecutive losses entering this trade.`,
      category: "behavioral",
    });
  }

  // ════════════════════════════════════════════════════
  // CATEGORY D — COGNITIVE LOAD / FATIGUE
  // ════════════════════════════════════════════════════

  if (f.session_hours > 6) {
    signals.push({
      severity: "mid",
      tag: `${f.session_hours.toFixed(1)}h session`,
      description: `${f.session_hours.toFixed(1)} hours at the screen. Decision quality degrades with extended screen time.`,
      category: "fatigue",
    });
  }

  if (f.late_night_flag) {
    signals.push({
      severity: "mid",
      tag: "late session",
      description:
        "Trading outside normal waking hours. Cognitive performance is significantly reduced.",
      category: "fatigue",
    });
  }

  if (f.is_friday && f.weekly_pnl_norm < -0.5) {
    signals.push({
      severity: "mid",
      tag: "Friday push",
      description:
        "Behind on the week and trading into Friday. Breakeven-chasing under time pressure is high-risk.",
      category: "behavioral",
    });
  }

  // ── Build outputs ──

  const flagTags: string[] = [];
  if (f.is_revenge_candidate) flagTags.push("#revenge_trading");
  if (f.is_tilt_candidate) flagTags.push("#tilt_pattern");
  if (f.is_fomo_candidate) flagTags.push("#fomo_candidate");
  if (f.lot_vs_avg > 1.8) flagTags.push("#oversized_position");
  if (dailyLossPct > 0.6) flagTags.push("#breach_proximity");
  if (f.session_hours > 6) flagTags.push("#session_fatigue");
  if (f.late_night_flag) flagTags.push("#late_night");
  if (f.news_window_flag) flagTags.push("#news_window");
  if (f.consecutive_losses >= 3) flagTags.push("#loss_streak");

  return {
    signals,
    breachProximity: {
      dailyLossPct: Math.round(dailyLossPct * 1000) / 1000,
      maxDdPct: Math.round(maxDdPct * 1000) / 1000,
      sizeVsMax: Math.round(sizeVsMax * 1000) / 1000,
    },
    behavioralProxies: {
      revenge: !!f.is_revenge_candidate,
      tilt: !!f.is_tilt_candidate,
      fomo: !!f.is_fomo_candidate,
    },
    volatilityContext: {
      volZScore: Math.round(f.instrument_volatility_zscore * 1000) / 1000,
      nearNews: !!f.news_window_flag,
      spreadElevated: f.spread_vs_avg > 1.5,
    },
    flagTags,
  };
}
