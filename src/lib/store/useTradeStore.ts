// ============================================================================
// TradOS — Zustand Global State Store
// Single source of truth for the 3-column terminal
// ============================================================================

import { create } from "zustand";
import { devtools, subscribeWithSelector } from "zustand/middleware";
import type {
  Instrument,
  TradeDirection,
  LeverageRatio,
  ChartTimeframe,
  RiskBadge,
  SessionState,
  Trade,
  Candle,
  LimitBarState,
} from "@/types";
import type { RiskEngineResult } from "@/lib/risk-engine";

// ────────────────────────────────────────────────────────────────────────────
// State Shape
// ────────────────────────────────────────────────────────────────────────────

interface TradeSetupSlice {
  symbol: Instrument;
  direction: TradeDirection;
  lotSize: number;
  leverage: LeverageRatio;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
}

interface SessionSlice {
  sessionId: string | null;
  sessionState: SessionState | null;
  isSessionActive: boolean;
}

interface RiskSlice {
  currentEvaluation: RiskEngineResult | null;
  isEvaluating: boolean;
  evaluationHistory: RiskEngineResult[];
}

interface ChartSlice {
  timeframe: ChartTimeframe;
  candles: Candle[];
  currentPrice: number;
  atrZScore: number;
}

interface TradeHistorySlice {
  recentTrades: Trade[];
  tradesToday: Trade[];
}

interface UISlice {
  dailyLossBar: LimitBarState;
  maxDrawdownBar: LimitBarState;
  isCoachOpen: boolean;
  coachConversationId: string | null;
}

export interface TradeStoreState
  extends TradeSetupSlice,
    SessionSlice,
    RiskSlice,
    ChartSlice,
    TradeHistorySlice,
    UISlice {
  // ── Trade Setup Actions ──
  setSymbol: (symbol: Instrument) => void;
  setDirection: (direction: TradeDirection) => void;
  setLotSize: (lot: number) => void;
  setLeverage: (leverage: LeverageRatio) => void;
  setEntryPrice: (price: number) => void;
  setStopLoss: (sl: number | null) => void;
  setTakeProfit: (tp: number | null) => void;
  resetSetup: () => void;

  // ── Computed Trade Metrics ──
  getRiskReward: () => number | null;
  getMarginRequired: () => number;
  getRiskAmount: () => number | null;

  // ── Session Actions ──
  setSessionId: (id: string | null) => void;
  setSessionState: (state: SessionState | null) => void;
  startSession: () => void;
  endSession: () => void;

  // ── Risk Evaluation Actions ──
  setEvaluation: (result: RiskEngineResult) => void;
  clearEvaluation: () => void;
  setIsEvaluating: (evaluating: boolean) => void;

  // ── Chart Actions ──
  setTimeframe: (tf: ChartTimeframe) => void;
  setCandles: (candles: Candle[]) => void;
  appendCandle: (candle: Candle) => void;
  setCurrentPrice: (price: number) => void;
  setAtrZScore: (z: number) => void;

  // ── Trade History Actions ──
  setRecentTrades: (trades: Trade[]) => void;
  setTradesToday: (trades: Trade[]) => void;
  addClosedTrade: (trade: Trade) => void;

  // ── UI Actions ──
  updateLimitBars: (dailyPnl: number, drawdown: number, dailyLimit: number, ddLimit: number) => void;
  toggleCoach: () => void;
  setCoachConversationId: (id: string | null) => void;
}

// ────────────────────────────────────────────────────────────────────────────
// Defaults
// ────────────────────────────────────────────────────────────────────────────

const DEFAULT_SETUP: TradeSetupSlice = {
  symbol: "XAUUSD",
  direction: "BUY",
  lotSize: 1.0,
  leverage: "1:100",
  entryPrice: 0,
  stopLoss: null,
  takeProfit: null,
};

function computeSeverity(pct: number): "green" | "amber" | "red" {
  if (pct >= 80) return "red";
  if (pct >= 50) return "amber";
  return "green";
}

function parseLeverageMultiplier(lev: LeverageRatio): number {
  const parts = lev.split(":");
  return parseInt(parts[1], 10);
}

// ────────────────────────────────────────────────────────────────────────────
// Store
// ────────────────────────────────────────────────────────────────────────────

export const useTradeStore = create<TradeStoreState>()(
  devtools(
    subscribeWithSelector((set, get) => ({
      // ── Initial State ──
      ...DEFAULT_SETUP,

      // Session
      sessionId: null,
      sessionState: null,
      isSessionActive: false,

      // Risk
      currentEvaluation: null,
      isEvaluating: false,
      evaluationHistory: [],

      // Chart
      timeframe: "5m",
      candles: [],
      currentPrice: 0,
      atrZScore: 1.0,

      // Trade History
      recentTrades: [],
      tradesToday: [],

      // UI
      dailyLossBar: {
        label: "Daily Loss Limit",
        current: 0,
        limit: 500,
        percentage: 0,
        severity: "green",
      },
      maxDrawdownBar: {
        label: "Max Drawdown",
        current: 0,
        limit: 2000,
        percentage: 0,
        severity: "green",
      },
      isCoachOpen: false,
      coachConversationId: null,

      // ════════════════════════════════════════════════════
      // TRADE SETUP ACTIONS
      // ════════════════════════════════════════════════════

      setSymbol: (symbol) => set({ symbol }, false, "setSymbol"),
      setDirection: (direction) => set({ direction }, false, "setDirection"),
      setLotSize: (lotSize) => set({ lotSize: Math.max(0.01, lotSize) }, false, "setLotSize"),
      setLeverage: (leverage) => set({ leverage }, false, "setLeverage"),
      setEntryPrice: (entryPrice) => set({ entryPrice }, false, "setEntryPrice"),
      setStopLoss: (stopLoss) => set({ stopLoss }, false, "setStopLoss"),
      setTakeProfit: (takeProfit) => set({ takeProfit }, false, "setTakeProfit"),
      resetSetup: () => set(DEFAULT_SETUP, false, "resetSetup"),

      // ── Computed Metrics ──

      getRiskReward: () => {
        const { entryPrice, stopLoss, takeProfit, direction } = get();
        if (!stopLoss || !takeProfit || !entryPrice) return null;

        const risk =
          direction === "BUY"
            ? entryPrice - stopLoss
            : stopLoss - entryPrice;

        const reward =
          direction === "BUY"
            ? takeProfit - entryPrice
            : entryPrice - takeProfit;

        if (risk <= 0) return null;
        return Math.round((reward / risk) * 100) / 100;
      },

      getMarginRequired: () => {
        const { lotSize, leverage, entryPrice } = get();
        if (!entryPrice) return 0;
        const multiplier = parseLeverageMultiplier(leverage);
        // Standard lot = 100,000 units; margin = (lots × 100,000 × price) / leverage
        return (lotSize * 100_000 * entryPrice) / multiplier;
      },

      getRiskAmount: () => {
        const { entryPrice, stopLoss, lotSize, direction } = get();
        if (!stopLoss || !entryPrice) return null;

        const pipDiff =
          direction === "BUY"
            ? entryPrice - stopLoss
            : stopLoss - entryPrice;

        // Simplified: risk = pip difference × lot size × pip value
        // Pip value varies by instrument; using rough $10/pip for standard lot
        return Math.abs(pipDiff) * lotSize * 10;
      },

      // ════════════════════════════════════════════════════
      // SESSION ACTIONS
      // ════════════════════════════════════════════════════

      setSessionId: (sessionId) => set({ sessionId }, false, "setSessionId"),

      setSessionState: (sessionState) =>
        set(
          {
            sessionState,
            isSessionActive: sessionState?.status === "ACTIVE",
          },
          false,
          "setSessionState"
        ),

      startSession: () =>
        set({ isSessionActive: true }, false, "startSession"),

      endSession: () =>
        set(
          {
            isSessionActive: false,
            sessionState: null,
            sessionId: null,
          },
          false,
          "endSession"
        ),

      // ════════════════════════════════════════════════════
      // RISK EVALUATION ACTIONS
      // ════════════════════════════════════════════════════

      setEvaluation: (result) =>
        set(
          (state) => ({
            currentEvaluation: result,
            isEvaluating: false,
            evaluationHistory: [result, ...state.evaluationHistory].slice(0, 50),
          }),
          false,
          "setEvaluation"
        ),

      clearEvaluation: () =>
        set({ currentEvaluation: null }, false, "clearEvaluation"),

      setIsEvaluating: (isEvaluating) =>
        set({ isEvaluating }, false, "setIsEvaluating"),

      // ════════════════════════════════════════════════════
      // CHART ACTIONS
      // ════════════════════════════════════════════════════

      setTimeframe: (timeframe) => set({ timeframe }, false, "setTimeframe"),

      setCandles: (candles) =>
        set(
          {
            candles,
            currentPrice: candles.length > 0 ? candles[candles.length - 1].close : 0,
          },
          false,
          "setCandles"
        ),

      appendCandle: (candle) =>
        set(
          (state) => {
            const existing = [...state.candles];
            const last = existing[existing.length - 1];

            if (last && last.time === candle.time) {
              // Same bar — update in place
              existing[existing.length - 1] = candle;
            } else if (!last || candle.time > last.time) {
              // New bar — append
              existing.push(candle);
              // Keep last 500 candles in memory
              if (existing.length > 500) existing.shift();
            }
            // Older/out-of-order candles are ignored so timestamps stay unique

            return { candles: existing, currentPrice: candle.close };
          },
          false,
          "appendCandle"
        ),

      setCurrentPrice: (currentPrice) =>
        set({ currentPrice }, false, "setCurrentPrice"),

      setAtrZScore: (atrZScore) =>
        set({ atrZScore }, false, "setAtrZScore"),

      // ════════════════════════════════════════════════════
      // TRADE HISTORY ACTIONS
      // ════════════════════════════════════════════════════

      setRecentTrades: (recentTrades) =>
        set({ recentTrades }, false, "setRecentTrades"),

      setTradesToday: (tradesToday) =>
        set({ tradesToday }, false, "setTradesToday"),

      addClosedTrade: (trade) =>
        set(
          (state) => ({
            recentTrades: [trade, ...state.recentTrades].slice(0, 50),
            tradesToday: [trade, ...state.tradesToday],
          }),
          false,
          "addClosedTrade"
        ),

      // ════════════════════════════════════════════════════
      // UI ACTIONS
      // ════════════════════════════════════════════════════

      updateLimitBars: (dailyPnl, drawdown, dailyLimit, ddLimit) => {
        const dailyLossPct = dailyLimit > 0 ? (Math.abs(dailyPnl) / dailyLimit) * 100 : 0;
        const ddPct = ddLimit > 0 ? (Math.abs(drawdown) / ddLimit) * 100 : 0;

        set(
          {
            dailyLossBar: {
              label: "Daily Loss Limit",
              current: Math.abs(dailyPnl),
              limit: dailyLimit,
              percentage: Math.min(dailyLossPct, 100),
              severity: computeSeverity(dailyLossPct),
            },
            maxDrawdownBar: {
              label: "Max Drawdown",
              current: Math.abs(drawdown),
              limit: ddLimit,
              percentage: Math.min(ddPct, 100),
              severity: computeSeverity(ddPct),
            },
          },
          false,
          "updateLimitBars"
        );
      },

      toggleCoach: () =>
        set((state) => ({ isCoachOpen: !state.isCoachOpen }), false, "toggleCoach"),

      setCoachConversationId: (coachConversationId) =>
        set({ coachConversationId }, false, "setCoachConversationId"),
    })),
    { name: "TradOS-Store" }
  )
);
