// ============================================================================
// TradOS — Risk Engine Public API
// Single entry point: evaluatePreTradeRisk()
// Orchestrates: feature hydration → inference → signal extraction
// ============================================================================

export { hydrateFeatures, featureVectorToArray } from "./feature-hydrator";
export type { TradeContext, HydrationContext, FeatureVector } from "./feature-hydrator";

export { extractSignals } from "./signal-extractor";
export type {
  BehavioralSignal,
  SignalSeverity,
  BreachProximity,
  BehavioralProxies,
  VolatilityContext,
  SignalExtractionResult,
} from "./signal-extractor";

export { inferRiskLocal, inferRiskRemote } from "./inference";
export type { RiskEngineResult, FeatureContribution } from "./inference";

import { hydrateFeatures } from "./feature-hydrator";
import type { HydrationContext } from "./feature-hydrator";
import { inferRiskLocal, inferRiskRemote } from "./inference";
import type { RiskEngineResult } from "./inference";

// ────────────────────────────────────────────────────────────────────────────
// Orchestrator
// ────────────────────────────────────────────────────────────────────────────

export interface EvaluationOptions {
  /** Use FastAPI production model if available */
  useRemote?: boolean;
  /** Override the FastAPI URL */
  apiUrl?: string;
}

/**
 * Full pre-trade risk evaluation pipeline.
 *
 * Usage:
 * ```ts
 * const result = await evaluatePreTradeRisk({
 *   trade: {
 *     symbol: "XAUUSD",
 *     direction: "BUY",
 *     lotSize: 2.0,
 *     leverage: "1:100",
 *     entryPrice: 2650.50,
 *     stopLoss: 2645.00,
 *     takeProfit: 2665.00,
 *     volatilityZScore: 1.2,
 *     spreadVsAvg: 1.1,
 *     nearNews: false,
 *   },
 *   profile: userProfile,
 *   session: activeSession,
 *   closedTrades: recentTrades,
 * });
 *
 * // result.riskScore      → 0.4231
 * // result.badge          → "WARN"
 * // result.signals.flagTags → ["#revenge_trading", "#oversized_position"]
 * ```
 */
export async function evaluatePreTradeRisk(
  ctx: HydrationContext,
  options: EvaluationOptions = {}
): Promise<RiskEngineResult> {
  // Step 1: Hydrate the 30-feature vector from context
  const features = hydrateFeatures(ctx);

  // Step 2: Run inference (remote if available, local fallback)
  if (options.useRemote) {
    return inferRiskRemote(features, options.apiUrl);
  }

  return inferRiskLocal(features);
}

/**
 * Quick local-only evaluation (no async, no network).
 * Use this for real-time UI updates as the trader adjusts parameters.
 */
export function evaluatePreTradeRiskSync(
  ctx: HydrationContext
): RiskEngineResult {
  const features = hydrateFeatures(ctx);
  return inferRiskLocal(features);
}
