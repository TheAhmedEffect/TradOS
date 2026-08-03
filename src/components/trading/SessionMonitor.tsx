// ============================================================================
// TradOS — Session Monitor (Middle Column, Bottom)
// Live session state: trades, win rate, P&L, streaks, duration
// ============================================================================

"use client";

import { useEffect, useState } from "react";
import { useTradeStore } from "@/lib/store/useTradeStore";
import { cn, formatCurrency } from "@/lib/utils";

function StatCell({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="text-center">
      <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-0.5">
        {label}
      </div>
      <div
        className={cn(
          "font-mono text-sm font-semibold",
          color ?? "text-[var(--text-secondary)]"
        )}
      >
        {value}
      </div>
    </div>
  );
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m.toString().padStart(2, "0")}m`;
}

export function SessionMonitor() {
  const session = useTradeStore((s) => s.sessionState);
  const tradesToday = useTradeStore((s) => s.tradesToday);
  const [elapsed, setElapsed] = useState(0);

  // Tick the elapsed timer
  useEffect(() => {
    const interval = setInterval(() => {
      if (session?.started_at) {
        const start = new Date(session.started_at).getTime();
        setElapsed(Math.floor((Date.now() - start) / 1000));
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [session?.started_at]);

  // Compute stats from today's trades
  const wins = tradesToday.filter((t) => (t.pnl ?? 0) > 0).length;
  const losses = tradesToday.filter((t) => (t.pnl ?? 0) < 0).length;
  const totalPnl = tradesToday.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const winRate = tradesToday.length > 0 ? wins / tradesToday.length : 0;

  // Consecutive losses (for display)
  let streak = 0;
  for (let i = tradesToday.length - 1; i >= 0; i--) {
    if ((tradesToday[i].pnl ?? 0) < 0) streak++;
    else break;
  }

  const sessionHours = elapsed / 3600;
  const isFatigued = sessionHours > 6;

  return (
    <div className="flex flex-col flex-1">
      {/* ── Panel Header ── */}
      <div className="terminal-panel-header">
        <span>Session Monitor</span>
        <div className="flex items-center gap-1.5">
          <div
            className={cn(
              "w-1.5 h-1.5 rounded-full",
              session ? "bg-[var(--accent)] animate-pulse" : "bg-[var(--text-muted)]"
            )}
          />
          <span className="text-[10px] text-[var(--text-muted)]">
            {session ? "ACTIVE" : "IDLE"}
          </span>
        </div>
      </div>

      <div className="p-3 space-y-3">
        {/* ── Primary Stats Grid ── */}
        <div className="grid grid-cols-4 gap-2 p-2 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
          <StatCell label="Trades" value={tradesToday.length} />
          <StatCell
            label="Win Rate"
            value={`${(winRate * 100).toFixed(0)}%`}
            color={
              winRate >= 0.5
                ? "text-[var(--buy-green)]"
                : tradesToday.length > 0
                  ? "text-[var(--sell-red)]"
                  : undefined
            }
          />
          <StatCell
            label="Session P&L"
            value={formatCurrency(totalPnl)}
            color={
              totalPnl > 0
                ? "text-[var(--buy-green)]"
                : totalPnl < 0
                  ? "text-[var(--sell-red)]"
                  : undefined
            }
          />
          <StatCell
            label="Duration"
            value={formatDuration(elapsed)}
            color={isFatigued ? "text-[var(--risk-warn)]" : undefined}
          />
        </div>

        {/* ── Secondary Stats ── */}
        <div className="grid grid-cols-3 gap-2">
          <div className="flex items-center justify-between p-2 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              W / L
            </span>
            <span className="font-mono text-xs font-semibold">
              <span className="text-[var(--buy-green)]">{wins}</span>
              <span className="text-[var(--text-muted)]"> / </span>
              <span className="text-[var(--sell-red)]">{losses}</span>
            </span>
          </div>

          <div className="flex items-center justify-between p-2 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              L-Streak
            </span>
            <span
              className={cn(
                "font-mono text-xs font-semibold",
                streak >= 3
                  ? "text-[var(--risk-crit)]"
                  : streak >= 2
                    ? "text-[var(--risk-warn)]"
                    : "text-[var(--text-secondary)]"
              )}
            >
              {streak}
            </span>
          </div>

          <div className="flex items-center justify-between p-2 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Fatigue
            </span>
            <span
              className={cn(
                "font-mono text-xs font-semibold",
                isFatigued
                  ? "text-[var(--risk-warn)]"
                  : "text-[var(--text-secondary)]"
              )}
            >
              {isFatigued ? "⚠ YES" : "NO"}
            </span>
          </div>
        </div>

        {/* ── Demo Simulation Controls ── */}
        <div className="p-2 rounded bg-[var(--surface-2)] border border-[var(--border-subtle)]">
          <div className="text-[9px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
            Demo Simulation
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => {
                const pnl = Math.round((Math.random() * 400 + 50) * 100) / 100;
                store_addDemoTrade(pnl);
              }}
              className="terminal-btn terminal-btn-ghost text-[10px] py-1.5 text-[var(--buy-green)] border-[var(--buy-green)]20 hover:bg-[var(--buy-green-dim)]"
            >
              + Sim Win
            </button>
            <button
              onClick={() => {
                const pnl = -Math.round((Math.random() * 400 + 50) * 100) / 100;
                store_addDemoTrade(pnl);
              }}
              className="terminal-btn terminal-btn-ghost text-[10px] py-1.5 text-[var(--sell-red)] border-[var(--sell-red)]20 hover:bg-[var(--sell-red-dim)]"
            >
              + Sim Loss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Helper: add a demo trade to the store ──
function store_addDemoTrade(pnl: number) {
  const store = useTradeStore.getState();
  const now = new Date().toISOString();

  store.addClosedTrade({
    id: crypto.randomUUID(),
    user_id: "demo",
    symbol: store.symbol,
    direction: store.direction,
    status: "CLOSED",
    lot_size: store.lotSize,
    leverage: store.leverage,
    margin_required: null,
    entry_price: store.entryPrice,
    stop_loss: store.stopLoss,
    take_profit: store.takeProfit,
    exit_price: store.entryPrice + (pnl > 0 ? 5 : -5),
    pnl,
    pnl_pips: pnl / 10,
    hold_duration_sec: Math.floor(Math.random() * 3600 + 300),
    risk_eval_id: null,
    risk_reward_ratio: null,
    risk_amount: null,
    session_id: null,
    notes: null,
    tags: [],
    opened_at: now,
    closed_at: now,
    created_at: now,
    updated_at: now,
  });

  // Update limit bars
  const trades = useTradeStore.getState().tradesToday;
  const dailyPnl = trades.reduce((s, t) => s + (t.pnl ?? 0), 0);
  if (dailyPnl < 0) {
    store.updateLimitBars(
      dailyPnl,
      dailyPnl * 1.5,
      store.dailyLossBar.limit,
      store.maxDrawdownBar.limit
    );
  }
}
