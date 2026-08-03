// ============================================================================
// TradOS — Feature Hydrator
// Converts live trade context into the 30-element feature vector
// Direct TypeScript port of main.py::hydrate_features()
// ============================================================================

import { FEATURE_LABELS } from "@/types";
import type { FeatureLabel, Trade, SessionState, Profile, Instrument } from "@/types";

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

export interface TradeContext {
  symbol: Instrument;
  direction: "BUY" | "SELL";
  lotSize: number;
  leverage: string;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  /** Instrument ATR z-score (1.0 = normal, >1.5 = elevated) */
  volatilityZScore: number;
  /** Current spread / rolling average spread */
  spreadVsAvg: number;
  /** Whether we're within ±15min of a macro news event */
  nearNews: boolean;
}

export interface HydrationContext {
  trade: TradeContext;
  profile: Profile;
  session: SessionState | null;
  closedTrades: Trade[];
}

export type FeatureVector = Record<FeatureLabel, number>;

// ────────────────────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────────────────────

function avg(arr: number[]): number {
  if (arr.length === 0) return 0;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function minutesBetween(a: string | null, b: Date): number {
  if (!a) return 60;
  const diff = (b.getTime() - new Date(a).getTime()) / 60_000;
  return Math.max(0.2, diff);
}

function safeDiv(num: number, den: number, fallback: number = 1.0): number {
  if (den === 0 || !isFinite(den)) return fallback;
  return num / den;
}

// ────────────────────────────────────────────────────────────────────────────
// Main Hydrator
// ────────────────────────────────────────────────────────────────────────────

export function hydrateFeatures(ctx: HydrationContext): FeatureVector {
  const { trade, profile, session, closedTrades } = ctx;
  const now = new Date();

  // ── Use last 20 closed trades as rolling baseline ──
  const last20 = closedTrades.slice(-20);
  const lots = last20.map((t) => t.lot_size);
  const pnls = last20.map((t) => t.pnl ?? 0);

  const avgLot = avg(lots) || 1.0;
  const medLot = median(lots) || 1.0;
  const absPnlAvg = avg(pnls.map(Math.abs)) || 150.0;

  // ── Today's trades ──
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const today = closedTrades.filter(
    (t) => new Date(t.created_at).getTime() >= todayStart.getTime()
  );
  const dailyPnl = today.reduce((s, t) => s + (t.pnl ?? 0), 0);

  // ── Streaks (iterate backwards through history) ──
  let consecutiveLosses = 0;
  let consecutiveWins = 0;

  for (let i = closedTrades.length - 1; i >= 0; i--) {
    if ((closedTrades[i].pnl ?? 0) < 0) consecutiveLosses++;
    else break;
  }
  for (let i = closedTrades.length - 1; i >= 0; i--) {
    if ((closedTrades[i].pnl ?? 0) > 0) consecutiveWins++;
    else break;
  }

  // ── Gap timing ──
  const gaps: number[] = [];
  for (let i = 1; i < closedTrades.length; i++) {
    const prev = closedTrades[i - 1].closed_at;
    const curr = closedTrades[i].opened_at ?? closedTrades[i].created_at;
    if (prev && curr) {
      const diffMin =
        (new Date(curr).getTime() - new Date(prev).getTime()) / 60_000;
      gaps.push(Math.max(1.0, diffMin));
    }
  }
  const avgGap = avg(gaps.slice(-20)) || 35.0;

  const lastTrade = closedTrades[closedTrades.length - 1];
  const minutesSinceLast = minutesBetween(
    lastTrade?.closed_at ?? null,
    now
  );

  // ── Drawdown from peak ──
  let cumPnl = 0;
  let peakPnl = 0;
  for (const t of closedTrades) {
    cumPnl += t.pnl ?? 0;
    peakPnl = Math.max(peakPnl, cumPnl);
  }
  const drawdownFromPeak = cumPnl - peakPnl;

  // ── Session hours ──
  const sessionStart = session?.started_at
    ? new Date(session.started_at)
    : todayStart;
  const sessionHours = Math.max(
    0,
    (now.getTime() - sessionStart.getTime()) / 3_600_000
  );

  // ── Previous trade context ──
  const prevPnl = lastTrade?.pnl ?? 0;
  const prevSymbol = lastTrade?.symbol ?? trade.symbol;
  const symbolSwitch = trade.symbol !== prevSymbol ? 1 : 0;

  // ── Lot ratios ──
  const lotVsAvg = safeDiv(trade.lotSize, avgLot);
  const gapVsAvg = safeDiv(minutesSinceLast, avgGap);
  const typicalDaily = Math.max(2.0, closedTrades.length / 6);

  // ── Weekly P&L (rough: sum of last 5 trading days) ──
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  weekStart.setHours(0, 0, 0, 0);
  const weeklyTrades = closedTrades.filter(
    (t) => new Date(t.created_at).getTime() >= weekStart.getTime()
  );
  const weeklyPnl = weeklyTrades.reduce((s, t) => s + (t.pnl ?? 0), 0);

  // ── Hold time ratio ──
  const holdDurations = last20
    .map((t) => t.hold_duration_sec)
    .filter((d): d is number => d !== null && d > 0);
  const avgHoldRecent = avg(holdDurations.slice(-10));
  const avgHoldAll = avg(holdDurations);
  const avgHoldRatio =
    avgHoldAll > 0 ? safeDiv(avgHoldRecent, avgHoldAll) : 1.0;

  // ── Prop firm limits ──
  const dailyLossLimit = profile.daily_loss_limit;
  const maxDdLimit = profile.max_drawdown_limit;
  const planMaxLots = profile.max_lot_size;

  const accountDailyLossPct =
    dailyPnl < 0 ? Math.abs(dailyPnl) / dailyLossLimit : 0;
  const accountMaxDdPct = Math.abs(drawdownFromPeak) / maxDdLimit;
  const sizeVsPlanMax = trade.lotSize / planMaxLots;

  // ── Time features ──
  const hour = now.getHours();
  const dayOfWeek = now.getDay(); // 0=Sun in JS, but model uses 0=Mon
  const adjustedDay = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // convert to Mon=0

  // ── Composite behavioral proxies ──
  // Revenge: previous loss + size up 1.5x + re-entry within 5 min
  const isRevengeCandidate =
    prevPnl < 0 && lotVsAvg > 1.5 && minutesSinceLast < 5 ? 1 : 0;

  // Tilt: 3+ consecutive losses + size up 1.2x + trading faster than average
  const isTiltCandidate =
    consecutiveLosses >= 3 && lotVsAvg > 1.2 && gapVsAvg < 0.5 ? 1 : 0;

  // FOMO: long gap + oversized + symbol switch
  const isFomoCandidate =
    minutesSinceLast > 120 && lotVsAvg > 1.5 && symbolSwitch === 1 ? 1 : 0;

  // ── Cognitive load ──
  const isOffHours = hour < 7 || hour >= 17 ? 1 : 0;
  const lateNightFlag = hour < 6 || hour >= 22 ? 1 : 0;
  const isFriday = adjustedDay === 4 ? 1 : 0;

  // ── Build the 30-feature vector in exact FEATURE_LABELS order ──
  const features: FeatureVector = {
    lot_vs_avg: lotVsAvg,
    lot_vs_median: safeDiv(trade.lotSize, medLot),
    consecutive_losses: consecutiveLosses,
    consecutive_wins: consecutiveWins,
    minutes_since_last: minutesSinceLast,
    gap_vs_avg: gapVsAvg,
    trades_today: today.length,
    intensity_vs_avg: (today.length + 1) / typicalDaily,
    daily_pnl_before: dailyPnl,
    drawdown_from_peak: drawdownFromPeak,
    hour,
    is_off_hours: isOffHours,
    session_hours: sessionHours,
    day_of_week: adjustedDay,
    is_friday: isFriday,
    prev_trade_was_loss: prevPnl < 0 ? 1 : 0,
    prev_trade_pnl_norm: safeDiv(prevPnl, absPnlAvg, 0),
    weekly_pnl_norm: safeDiv(weeklyPnl, absPnlAvg * 4, 0),
    avg_hold_ratio: avgHoldRatio,
    symbol_symbol_switch: symbolSwitch,
    account_daily_loss_pct_of_limit: accountDailyLossPct,
    account_max_drawdown_pct_of_limit: accountMaxDdPct,
    size_vs_plan_max: sizeVsPlanMax,
    instrument_volatility_zscore: trade.volatilityZScore,
    news_window_flag: trade.nearNews ? 1 : 0,
    spread_vs_avg: trade.spreadVsAvg,
    is_revenge_candidate: isRevengeCandidate,
    is_tilt_candidate: isTiltCandidate,
    is_fomo_candidate: isFomoCandidate,
    late_night_flag: lateNightFlag,
  };

  return features;
}

/**
 * Convert FeatureVector to the ordered numeric array expected by the ML model.
 * Guarantees the array follows FEATURE_LABELS order.
 */
export function featureVectorToArray(features: FeatureVector): number[] {
  return FEATURE_LABELS.map((label) => {
    const val = features[label];
    if (val === undefined || val === null || !isFinite(val)) return 0;
    return val;
  });
}
