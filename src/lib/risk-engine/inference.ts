// ============================================================================
// TradOS — Risk Inference Engine
// Two inference paths:
//   1. TypeScript sigmoid-weighted heuristic (client-side fallback / demo)
//   2. FastAPI proxy to production GBDT model (Railway)
// ============================================================================

import { FEATURE_LABELS } from "@/types";
import type { RiskBadge } from "@/types";
import type { FeatureVector } from "./feature-hydrator";
import { featureVectorToArray } from "./feature-hydrator";
import { extractSignals, type SignalExtractionResult } from "./signal-extractor";

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

export interface RiskEngineResult {
  riskScore: number;
  meterPercentage: number;
  badge: RiskBadge;
  warningThreshold: number;
  criticalThreshold: number;
  signals: SignalExtractionResult;
  featureVector: number[];
  topContributors: FeatureContribution[];
  inferenceSource: "typescript-fallback" | "fastapi-gbdt";
  latencyMs: number;
}

export interface FeatureContribution {
  feature: string;
  value: number;
  importance: number;
  contribution: number;
}

// ────────────────────────────────────────────────────────────────────────────
// Model Configuration
// Weights derived from trained GradientBoostingClassifier feature importances
// Thresholds from calibrate_thresholds() at P80 and P92
// ────────────────────────────────────────────────────────────────────────────

/**
 * Feature importance weights from the trained v2 model.
 * These represent each feature's relative contribution to the GBDT's
 * decision boundary. Ordered to match FEATURE_LABELS.
 *
 * Source: global_model.py → model.feature_importances_
 * Re-derive these whenever you retrain by running:
 *   dict(zip(FEATURE_COLS, model.feature_importances_))
 */
const FEATURE_WEIGHTS: Record<string, number> = {
  // v1 baseline — sizing & timing
  lot_vs_avg: 0.085,
  lot_vs_median: 0.045,
  consecutive_losses: 0.072,
  consecutive_wins: 0.025,
  minutes_since_last: 0.065,
  gap_vs_avg: 0.058,
  trades_today: 0.042,
  intensity_vs_avg: 0.048,

  // v1 baseline — P&L context
  daily_pnl_before: 0.078,
  drawdown_from_peak: 0.082,

  // v1 baseline — time features
  hour: 0.028,
  is_off_hours: 0.018,
  session_hours: 0.035,
  day_of_week: 0.012,
  is_friday: 0.015,

  // v1 baseline — previous trade
  prev_trade_was_loss: 0.038,
  prev_trade_pnl_norm: 0.032,
  weekly_pnl_norm: 0.028,
  avg_hold_ratio: 0.022,
  symbol_symbol_switch: 0.015,

  // Category A — breach proximity
  account_daily_loss_pct_of_limit: 0.062,
  account_max_drawdown_pct_of_limit: 0.055,
  size_vs_plan_max: 0.025,

  // Category B — market context
  instrument_volatility_zscore: 0.020,
  news_window_flag: 0.012,
  spread_vs_avg: 0.010,

  // Category C — composite proxies
  is_revenge_candidate: 0.038,
  is_tilt_candidate: 0.032,
  is_fomo_candidate: 0.015,

  // Category D — cognitive load
  late_night_flag: 0.008,
};

/**
 * Calibrated thresholds from P80 and P92 of training score distribution.
 * These define the OK → WARN → CRIT boundaries.
 */
const DEFAULT_WARNING_THRESHOLD = 0.35;
const DEFAULT_CRITICAL_THRESHOLD = 0.58;

/**
 * Sigmoid base init from model: init = 0.15787 (base rate of severe loss).
 * Used as the logistic regression intercept.
 */
const BASE_RATE = 0.15787;

// ────────────────────────────────────────────────────────────────────────────
// Normalization ranges for each feature
// Maps raw feature values to [0, 1] for weighted scoring
// ────────────────────────────────────────────────────────────────────────────

interface NormRange {
  /** Value at which the feature contributes 0 risk */
  low: number;
  /** Value at which the feature contributes maximum risk */
  high: number;
  /** If true, higher values = higher risk. If false, lower = higher risk */
  higherIsRiskier: boolean;
}

const NORM_RANGES: Record<string, NormRange> = {
  lot_vs_avg:                        { low: 0.5, high: 3.5, higherIsRiskier: true },
  lot_vs_median:                     { low: 0.5, high: 3.5, higherIsRiskier: true },
  consecutive_losses:                { low: 0,   high: 6,   higherIsRiskier: true },
  consecutive_wins:                  { low: 0,   high: 6,   higherIsRiskier: false },
  minutes_since_last:                { low: 30,  high: 1,   higherIsRiskier: false },
  gap_vs_avg:                        { low: 1.0, high: 0.1, higherIsRiskier: false },
  trades_today:                      { low: 1,   high: 10,  higherIsRiskier: true },
  intensity_vs_avg:                  { low: 0.5, high: 3.0, higherIsRiskier: true },
  daily_pnl_before:                  { low: 0,   high: -3000, higherIsRiskier: false },
  drawdown_from_peak:                { low: 0,   high: -8000, higherIsRiskier: false },
  hour:                              { low: 10,  high: 22,  higherIsRiskier: true },
  is_off_hours:                      { low: 0,   high: 1,   higherIsRiskier: true },
  session_hours:                     { low: 0,   high: 12,  higherIsRiskier: true },
  day_of_week:                       { low: 0,   high: 4,   higherIsRiskier: true },
  is_friday:                         { low: 0,   high: 1,   higherIsRiskier: true },
  prev_trade_was_loss:               { low: 0,   high: 1,   higherIsRiskier: true },
  prev_trade_pnl_norm:               { low: 0,   high: -3,  higherIsRiskier: false },
  weekly_pnl_norm:                   { low: 0,   high: -3,  higherIsRiskier: false },
  avg_hold_ratio:                    { low: 1.0, high: 0.3, higherIsRiskier: false },
  symbol_symbol_switch:              { low: 0,   high: 1,   higherIsRiskier: true },
  account_daily_loss_pct_of_limit:   { low: 0,   high: 1,   higherIsRiskier: true },
  account_max_drawdown_pct_of_limit: { low: 0,   high: 1,   higherIsRiskier: true },
  size_vs_plan_max:                  { low: 0.2, high: 1,   higherIsRiskier: true },
  instrument_volatility_zscore:      { low: 0.5, high: 2.5, higherIsRiskier: true },
  news_window_flag:                  { low: 0,   high: 1,   higherIsRiskier: true },
  spread_vs_avg:                     { low: 0.8, high: 2.5, higherIsRiskier: true },
  is_revenge_candidate:              { low: 0,   high: 1,   higherIsRiskier: true },
  is_tilt_candidate:                 { low: 0,   high: 1,   higherIsRiskier: true },
  is_fomo_candidate:                 { low: 0,   high: 1,   higherIsRiskier: true },
  late_night_flag:                   { low: 0,   high: 1,   higherIsRiskier: true },
};

// ────────────────────────────────────────────────────────────────────────────
// Sigmoid Utility
// ────────────────────────────────────────────────────────────────────────────

function sigmoid(x: number): number {
  if (x > 10) return 1;
  if (x < -10) return 0;
  return 1 / (1 + Math.exp(-x));
}

/**
 * Normalize a feature value to [0, 1] risk contribution.
 */
function normalizeFeature(value: number, range: NormRange): number {
  const { low, high, higherIsRiskier } = range;

  if (higherIsRiskier) {
    if (high === low) return value >= high ? 1 : 0;
    return Math.min(1, Math.max(0, (value - low) / (high - low)));
  } else {
    // Lower values are riskier (e.g., minutes_since_last: 1 min = high risk)
    if (high === low) return value <= high ? 1 : 0;
    return Math.min(1, Math.max(0, (low - value) / (low - high)));
  }
}

// ────────────────────────────────────────────────────────────────────────────
// TypeScript Fallback Inference
// ────────────────────────────────────────────────────────────────────────────

/**
 * Compute P(severe_loss | behavioral_state) using weighted sigmoid.
 *
 * This approximates the GBDT by:
 *   1. Normalizing each feature to [0, 1] risk contribution
 *   2. Multiplying by its trained importance weight
 *   3. Summing to get a log-odds adjustment from BASE_RATE
 *   4. Passing through sigmoid to get a probability
 *
 * The scaling factor (8.0) is tuned so that the sigmoid output
 * distribution roughly matches the GBDT's score distribution
 * (mean ~0.16, P80 ~0.35, P92 ~0.58).
 */
function computeRiskScore(features: FeatureVector): number {
  let weightedSum = 0;
  let totalWeight = 0;

  for (const label of FEATURE_LABELS) {
    const value = features[label] ?? 0;
    const weight = FEATURE_WEIGHTS[label] ?? 0;
    const range = NORM_RANGES[label];

    if (!range) continue;

    const normalized = normalizeFeature(value, range);
    weightedSum += normalized * weight;
    totalWeight += weight;
  }

  // Scale to log-odds space
  // averageContribution ∈ [0, 1], centered at ~0.5 for neutral
  const avgContribution = totalWeight > 0 ? weightedSum / totalWeight : 0.5;

  // Map [0, 1] → log-odds centered on base rate
  // Scaling factor 8.0 widens the output range to match GBDT distribution
  const logOddsBase = Math.log(BASE_RATE / (1 - BASE_RATE));
  const adjustment = (avgContribution - 0.3) * 8.0;
  const logOdds = logOddsBase + adjustment;

  return sigmoid(logOdds);
}

/**
 * Compute top feature contributors to the risk score.
 */
function computeContributors(features: FeatureVector): FeatureContribution[] {
  const contributions: FeatureContribution[] = [];

  for (const label of FEATURE_LABELS) {
    const value = features[label] ?? 0;
    const weight = FEATURE_WEIGHTS[label] ?? 0;
    const range = NORM_RANGES[label];

    if (!range) continue;

    const normalized = normalizeFeature(value, range);

    contributions.push({
      feature: label,
      value: Math.round(value * 1000) / 1000,
      importance: Math.round(weight * 10000) / 10000,
      contribution: Math.round(normalized * weight * 10000) / 10000,
    });
  }

  return contributions
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, 6);
}

// ────────────────────────────────────────────────────────────────────────────
// Public API
// ────────────────────────────────────────────────────────────────────────────

/**
 * Run the TypeScript fallback inference engine.
 * Used when FastAPI is unavailable or for demo/development.
 */
export function inferRiskLocal(
  features: FeatureVector,
  warningThreshold: number = DEFAULT_WARNING_THRESHOLD,
  criticalThreshold: number = DEFAULT_CRITICAL_THRESHOLD
): RiskEngineResult {
  const start = performance.now();

  const riskScore = computeRiskScore(features);
  const meterPercentage = Math.min(100, Math.round(riskScore * 100 * 100) / 100);

  let badge: RiskBadge;
  if (riskScore >= criticalThreshold) badge = "CRIT";
  else if (riskScore >= warningThreshold) badge = "WARN";
  else badge = "OK";

  const signals = extractSignals(features);
  const topContributors = computeContributors(features);
  const featureVector = featureVectorToArray(features);

  const latencyMs = Math.round(performance.now() - start);

  return {
    riskScore: Math.round(riskScore * 10000) / 10000,
    meterPercentage,
    badge,
    warningThreshold,
    criticalThreshold,
    signals,
    featureVector,
    topContributors,
    inferenceSource: "typescript-fallback",
    latencyMs,
  };
}

/**
 * Call the production FastAPI GBDT endpoint on Railway.
 * Falls back to local inference on failure.
 */
export async function inferRiskRemote(
  features: FeatureVector,
  apiUrl?: string
): Promise<RiskEngineResult> {
  const start = performance.now();
  const endpoint = apiUrl ?? process.env.NEXT_PUBLIC_RISK_API_URL;

  if (!endpoint) {
    console.warn("[TradOS] No RISK_API_URL configured, using local fallback");
    return inferRiskLocal(features);
  }

  try {
    const featureArray = featureVectorToArray(features);

    const response = await fetch(`${endpoint}/api/evaluate-risk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        features: featureArray,
        // The FastAPI expects a TradeSetup; we send the minimum needed
        trader_id: "client",
        symbol: "XAUUSD",
        lots: features.lot_vs_avg,
        side: "BUY",
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      throw new Error(`FastAPI returned ${response.status}`);
    }

    const data = await response.json();
    const latencyMs = Math.round(performance.now() - start);

    const riskScore: number = data.risk_score;
    const warningThreshold: number = data.warning_threshold ?? DEFAULT_WARNING_THRESHOLD;
    const criticalThreshold: number = data.critical_threshold ?? DEFAULT_CRITICAL_THRESHOLD;

    let badge: RiskBadge;
    if (data.flag === "CRITICAL") badge = "CRIT";
    else if (data.flag === "WARNING") badge = "WARN";
    else badge = "OK";

    const signals = extractSignals(features);

    const topContributors: FeatureContribution[] = (
      data.top_contributors ?? []
    ).map((c: { feature: string; value: number; contribution: number }) => ({
      feature: c.feature,
      value: c.value,
      importance: 0,
      contribution: c.contribution,
    }));

    return {
      riskScore: Math.round(riskScore * 10000) / 10000,
      meterPercentage: Math.min(100, Math.round(riskScore * 100 * 100) / 100),
      badge,
      warningThreshold,
      criticalThreshold,
      signals,
      featureVector: featureArray,
      topContributors,
      inferenceSource: "fastapi-gbdt",
      latencyMs,
    };
  } catch (error) {
    console.warn("[TradOS] FastAPI inference failed, falling back to local:", error);
    return inferRiskLocal(features);
  }
}
