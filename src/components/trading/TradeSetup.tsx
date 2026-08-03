// ============================================================================
// TradOS — Trade Setup Panel (Middle Column, Top)
// BUY/SELL toggle, position sizing, SL/TP, risk metrics, evaluate button
// ============================================================================

"use client";

import { useCallback, useState } from "react";
import { useTradeStore } from "@/lib/store/useTradeStore";
import { evaluatePreTradeRiskSync } from "@/lib/risk-engine";
import type { TradeContext } from "@/lib/risk-engine";
import type { LeverageRatio } from "@/types";
import { DEFAULT_PREFERRED_INSTRUMENTS } from "@/types";
import { cn, formatPrice, formatCurrency } from "@/lib/utils";

const LEVERAGE_OPTIONS: LeverageRatio[] = ["1:30", "1:100", "1:200", "1:500"];

export function TradeSetup() {
  const store = useTradeStore();
  const [isEvaluating, setIsEvaluatingLocal] = useState(false);

  const rr = store.getRiskReward();
  const margin = store.getMarginRequired();
  const riskAmount = store.getRiskAmount();

  // ── Evaluate Pre-Trade Risk ──
  const handleEvaluate = useCallback(() => {
    setIsEvaluatingLocal(true);
    store.setIsEvaluating(true);

    // Small delay for visual feedback
    setTimeout(() => {
      const tradeContext: TradeContext = {
        symbol: store.symbol,
        direction: store.direction,
        lotSize: store.lotSize,
        leverage: store.leverage,
        entryPrice: store.entryPrice,
        stopLoss: store.stopLoss,
        takeProfit: store.takeProfit,
        volatilityZScore: store.atrZScore,
        spreadVsAvg: 1.0,
        nearNews: false,
      };

      const result = evaluatePreTradeRiskSync({
        trade: tradeContext,
        profile: {
          id: "demo",
          display_name: "Demo Trader",
          avatar_url: null,
          timezone: "UTC",
          daily_loss_limit: store.dailyLossBar.limit,
          max_drawdown_limit: store.maxDrawdownBar.limit,
          max_lot_size: 5.0,
          default_leverage: store.leverage,
          account_balance: 100000,
          account_currency: "USD",
          preferred_instruments: DEFAULT_PREFERRED_INSTRUMENTS,
          off_hours_start: "22:00",
          off_hours_end: "06:00",
          max_trades_per_day: 10,
          max_session_hours: 8,
          stripe_customer_id: null,
          stripe_subscription_id: null,
          subscription_tier: "FREE",
          subscription_ends_at: null,
          onboarded_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        session: store.sessionState,
        closedTrades: store.recentTrades,
      });

      store.setEvaluation(result);
      setIsEvaluatingLocal(false);
    }, 300);
  }, [store]);

  const evaluation = store.currentEvaluation;
  const isCritBlocked = evaluation?.badge === "CRIT";
  const isExecuteDisabled = !evaluation || isCritBlocked;

  const handleExecute = useCallback(() => {
    if (isExecuteDisabled || !evaluation) return;

    console.log("Trade executed:", {
      symbol: store.symbol,
      direction: store.direction,
      lotSize: store.lotSize,
      leverage: store.leverage,
      entryPrice: store.entryPrice,
      stopLoss: store.stopLoss,
      takeProfit: store.takeProfit,
      riskScore: evaluation.riskScore,
    });

    store.resetSetup();
  }, [evaluation, isExecuteDisabled, store]);

  return (
    <div className="flex flex-col border-b border-[var(--border-subtle)]">
      {/* ── Panel Header ── */}
      <div className="terminal-panel-header">
        <span>Trade Setup</span>
        <span className="font-mono text-[var(--text-muted)]">{store.symbol}</span>
      </div>

      <div className="p-3 space-y-3">
        {/* ── BUY / SELL Toggle ── */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[var(--surface-3)]">
          <button
            onClick={() => store.setDirection("BUY")}
            className={cn(
              "py-2 text-xs font-bold uppercase tracking-wider rounded transition-all",
              store.direction === "BUY"
                ? "bg-[var(--buy-green)] text-white shadow-[0_0_12px_var(--buy-green-dim)]"
                : "text-[var(--text-tertiary)] hover:text-[var(--buy-green)]"
            )}
          >
            Buy / Long
          </button>
          <button
            onClick={() => store.setDirection("SELL")}
            className={cn(
              "py-2 text-xs font-bold uppercase tracking-wider rounded transition-all",
              store.direction === "SELL"
                ? "bg-[var(--sell-red)] text-white shadow-[0_0_12px_var(--sell-red-dim)]"
                : "text-[var(--text-tertiary)] hover:text-[var(--sell-red)]"
            )}
          >
            Sell / Short
          </button>
        </div>

        {/* ── Position Sizing Row ── */}
        <div className="grid grid-cols-2 gap-2">
          {/* Lot Size */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-1">
              Lot Size
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={store.lotSize}
              onChange={(e) => store.setLotSize(parseFloat(e.target.value) || 0.01)}
              className="terminal-input text-sm"
            />
          </div>

          {/* Leverage */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-1">
              Leverage
            </label>
            <select
              value={store.leverage}
              onChange={(e) => store.setLeverage(e.target.value as LeverageRatio)}
              className="terminal-input text-sm cursor-pointer"
            >
              {LEVERAGE_OPTIONS.map((lev) => (
                <option key={lev} value={lev}>
                  {lev}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* ── Price Levels ── */}
        <div className="grid grid-cols-3 gap-2">
          {/* Entry */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-1">
              Entry
            </label>
            <input
              type="number"
              step="0.01"
              value={store.entryPrice || ""}
              onChange={(e) => store.setEntryPrice(parseFloat(e.target.value) || 0)}
              className="terminal-input text-sm"
              placeholder={formatPrice(store.currentPrice, store.symbol)}
            />
          </div>

          {/* Stop Loss */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-1">
              Stop Loss
            </label>
            <input
              type="number"
              step="0.01"
              value={store.stopLoss ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                store.setStopLoss(val === "" ? null : parseFloat(val));
              }}
              className="terminal-input text-sm border-[var(--sell-red)]30"
              placeholder="—"
            />
          </div>

          {/* Take Profit */}
          <div>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] mb-1">
              Take Profit
            </label>
            <input
              type="number"
              step="0.01"
              value={store.takeProfit ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                store.setTakeProfit(val === "" ? null : parseFloat(val));
              }}
              className="terminal-input text-sm border-[var(--buy-green)]30"
              placeholder="—"
            />
          </div>
        </div>

        {/* ── Computed Metrics ── */}
        <div className="grid grid-cols-3 gap-2 p-2 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
          <div className="text-center">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
              Risk : Reward
            </div>
            <div className={cn(
              "font-mono text-sm font-bold",
              rr === null
                ? "text-[var(--text-muted)]"
                : rr >= 2
                  ? "text-[var(--buy-green)]"
                  : rr >= 1
                    ? "text-[var(--risk-warn)]"
                    : "text-[var(--sell-red)]"
            )}>
              {rr !== null ? `1:${rr.toFixed(1)}` : "—"}
            </div>
          </div>
          <div className="text-center">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
              Margin Req.
            </div>
            <div className="font-mono text-sm font-semibold text-[var(--text-secondary)]">
              {margin > 0 ? formatCurrency(margin) : "—"}
            </div>
          </div>
          <div className="text-center">
            <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
              Risk Amount
            </div>
            <div className={cn(
              "font-mono text-sm font-bold",
              riskAmount === null
                ? "text-[var(--text-muted)]"
                : "text-[var(--sell-red)]"
            )}>
              {riskAmount !== null ? formatCurrency(riskAmount) : "—"}
            </div>
          </div>
        </div>

        {/* ── Evaluate Button ── */}
        <button
          onClick={handleEvaluate}
          disabled={isEvaluating || store.entryPrice <= 0}
          className={cn(
            "w-full py-3 rounded font-bold text-sm uppercase tracking-wider transition-all",
            "bg-[var(--accent)] text-[var(--surface-0)]",
            "hover:bg-[var(--accent-hover)] hover:shadow-[0_0_20px_var(--accent-dim)]",
            "disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:shadow-none",
            isEvaluating && "animate-pulse"
          )}
        >
          {isEvaluating ? "Evaluating..." : "Evaluate Pre-Trade Risk"}
        </button>

        <button
          onClick={handleExecute}
          disabled={isExecuteDisabled}
          className={cn(
            "w-full terminal-btn terminal-btn-ghost mt-1.5 font-semibold text-sm",
            isCritBlocked || store.direction === "SELL"
              ? "text-[var(--sell-red)] hover:text-[var(--sell-red)]"
              : "text-[var(--buy-green)] hover:text-[var(--buy-green)]",
            isExecuteDisabled && "opacity-40 cursor-not-allowed"
          )}
        >
          {isCritBlocked ? "Blocked — Risk Critical" : "Execute Trade"}
        </button>
      </div>
    </div>
  );
}
