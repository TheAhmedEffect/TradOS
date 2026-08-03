// ============================================================================
// TradOS — Header Bar
// Asset selector + Loss Limit / Max Drawdown progress bars
// ============================================================================

"use client";

import { useTradeStore } from "@/lib/store/useTradeStore";
import { SUPPORTED_INSTRUMENTS } from "@/types";
import type { Instrument } from "@/types";
import { cn, formatPrice, formatCurrency } from "@/lib/utils";

// ── Limit Bar Sub-component ──

function LimitBar({
  label,
  current,
  limit,
  percentage,
  severity,
}: {
  label: string;
  current: number;
  limit: number;
  percentage: number;
  severity: "green" | "amber" | "red";
}) {
  return (
    <div className="flex items-center gap-3 min-w-[200px]">
      <div className="flex-1">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
            {label}
          </span>
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
            {formatCurrency(current)} / {formatCurrency(limit)}
          </span>
        </div>
        <div className="limit-bar-track">
          <div
            className={cn(
              "limit-bar-fill",
              severity === "green" && "limit-bar-green",
              severity === "amber" && "limit-bar-amber",
              severity === "red" && "limit-bar-red"
            )}
            style={{ width: `${Math.min(percentage, 100)}%` }}
          />
        </div>
      </div>
      <span
        className={cn(
          "font-mono text-xs font-semibold min-w-[36px] text-right",
          severity === "green" && "text-[var(--risk-ok)]",
          severity === "amber" && "text-[var(--risk-warn)]",
          severity === "red" && "text-[var(--risk-crit)]"
        )}
      >
        {percentage.toFixed(0)}%
      </span>
    </div>
  );
}

// ── Main Header ──

export function Header() {
  const symbol = useTradeStore((s) => s.symbol);
  const setSymbol = useTradeStore((s) => s.setSymbol);
  const currentPrice = useTradeStore((s) => s.currentPrice);
  const dailyLossBar = useTradeStore((s) => s.dailyLossBar);
  const maxDrawdownBar = useTradeStore((s) => s.maxDrawdownBar);

  return (
    <header className="flex items-center h-11 px-3 gap-4 bg-[var(--surface-1)] border-b border-[var(--border-subtle)] shrink-0">

      {/* ── Logo ── */}
      <div className="flex items-center gap-2 mr-2">
        <div className="w-5 h-5 rounded bg-[var(--accent)] flex items-center justify-center">
          <span className="text-[10px] font-bold text-[var(--surface-0)]">T</span>
        </div>
        <span className="text-xs font-bold tracking-wide text-[var(--text-primary)]">
          TradOS
        </span>
      </div>

      {/* ── Separator ── */}
      <div className="w-px h-5 bg-[var(--border-default)]" />

      {/* ── Asset Selector ── */}
      <div className="flex items-center gap-2">
        <select
          value={symbol}
          onChange={(e) => setSymbol(e.target.value as Instrument)}
          className="bg-[var(--surface-3)] border border-[var(--border-default)] rounded px-2 py-1
                     text-xs font-mono font-semibold text-[var(--text-primary)]
                     cursor-pointer outline-none focus:border-[var(--accent)]
                     appearance-none pr-6"
          style={{
            backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%238b97ad' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
            backgroundRepeat: "no-repeat",
            backgroundPosition: "right 6px center",
          }}
        >
          {SUPPORTED_INSTRUMENTS.map((inst) => (
            <option key={inst} value={inst}>
              {inst}
            </option>
          ))}
        </select>

        {/* ── Live Price ── */}
        {currentPrice > 0 && (
          <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">
            {formatPrice(currentPrice, symbol)}
          </span>
        )}
      </div>

      {/* ── Separator ── */}
      <div className="w-px h-5 bg-[var(--border-default)]" />

      {/* ── Limit Bars ── */}
      <div className="flex items-center gap-6 flex-1">
        <LimitBar {...dailyLossBar} />
        <LimitBar {...maxDrawdownBar} />
      </div>
    </header>
  );
}
