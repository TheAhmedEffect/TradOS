// ============================================================================
// TradOS — TradingView Lightweight Chart
// Candlestick chart with timeframe selector, OHLC overlay, ATR badge
// lightweight-charts v5 API
// ============================================================================

"use client";

import { useEffect, useRef, useCallback } from "react";
import { useTradeStore } from "@/lib/store/useTradeStore";
import { CHART_TIMEFRAMES } from "@/types";
import type { Candle, ChartTimeframe } from "@/types";
import { cn, formatPrice } from "@/lib/utils";

// lightweight-charts v5 types — dynamically imported to avoid SSR
type IChartApi = import("lightweight-charts").IChartApi;
type ISeriesApiAny = ReturnType<IChartApi["addSeries"]>;

export function LightweightChart() {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApiAny | null>(null);

  const symbol = useTradeStore((s) => s.symbol);
  const timeframe = useTradeStore((s) => s.timeframe);
  const setTimeframe = useTradeStore((s) => s.setTimeframe);
  const candles = useTradeStore((s) => s.candles);
  const atrZScore = useTradeStore((s) => s.atrZScore);

  // Get the last candle for OHLC display
  const lastCandle = candles.length > 0 ? candles[candles.length - 1] : null;

  // Initialize chart
  const initChart = useCallback(async () => {
    if (!containerRef.current) return;

    const { createChart, ColorType, CandlestickSeries } = await import(
      "lightweight-charts"
    );

    // Clean up existing chart
    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
      seriesRef.current = null;
    }

    const chart = createChart(containerRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: "#0c1017" },
        textColor: "#5a6577",
        fontSize: 11,
        fontFamily: "'JetBrains Mono', monospace",
      },
      grid: {
        vertLines: { color: "#1a223020" },
        horzLines: { color: "#1a223020" },
      },
      crosshair: {
        vertLine: {
          color: "#00d4aa40",
          labelBackgroundColor: "#00d4aa",
        },
        horzLine: {
          color: "#00d4aa40",
          labelBackgroundColor: "#00d4aa",
        },
      },
      rightPriceScale: {
        borderColor: "#1a2230",
        textColor: "#8b97ad",
      },
      timeScale: {
        borderColor: "#1a2230",
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: { vertTouchDrag: false },
    });

    // v5 API: use addSeries() with CandlestickSeries type
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderUpColor: "#22c55e",
      borderDownColor: "#ef4444",
      wickUpColor: "#22c55e80",
      wickDownColor: "#ef444480",
    });

    chartRef.current = chart;
    seriesRef.current = series;

    // Handle resize
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        chart.applyOptions({ width, height });
      }
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
    };
  }, []);

  // Initialize on mount
  useEffect(() => {
    const cleanup = initChart();
    return () => {
      cleanup?.then((fn) => fn?.());
    };
  }, [initChart]);

  // Update data when candles change
  useEffect(() => {
    if (!seriesRef.current || candles.length === 0) return;

    // De-duplicate by timestamp (keep last occurrence) and sort ascending.
    // lightweight-charts requires strictly ascending, unique time values.
    const byTime = new Map<number, Candle>();
    for (const c of candles) {
      byTime.set(c.time, c);
    }

    const chartData = Array.from(byTime.values())
      .sort((a, b) => a.time - b.time)
      .map((c) => ({
        time: c.time as import("lightweight-charts").UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }));

    seriesRef.current.setData(chartData);

    // Fit content with padding
    if (chartRef.current) {
      chartRef.current.timeScale().fitContent();
    }
  }, [candles]);

  // ATR z-score badge color
  const atrColor =
    atrZScore > 2.0
      ? "text-[var(--risk-crit)]"
      : atrZScore > 1.5
        ? "text-[var(--risk-warn)]"
        : "text-[var(--text-secondary)]";

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* ── Chart Toolbar ── */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--border-subtle)] shrink-0">
        {/* Timeframe Selector */}
        <div className="flex items-center gap-0.5">
          {CHART_TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              onClick={() => setTimeframe(tf as ChartTimeframe)}
              className={cn(
                "px-2 py-1 text-[11px] font-mono font-semibold rounded transition-colors",
                tf === timeframe
                  ? "bg-[var(--accent-dim)] text-[var(--accent)]"
                  : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] hover:bg-[var(--surface-3)]"
              )}
            >
              {tf}
            </button>
          ))}
        </div>

        {/* OHLC Overlay */}
        {lastCandle && (
          <div className="flex items-center gap-3 text-[11px] font-mono">
            <span className="text-[var(--text-tertiary)]">
              O{" "}
              <span className="text-[var(--text-secondary)]">
                {formatPrice(lastCandle.open, symbol)}
              </span>
            </span>
            <span className="text-[var(--text-tertiary)]">
              H{" "}
              <span className="text-[var(--text-secondary)]">
                {formatPrice(lastCandle.high, symbol)}
              </span>
            </span>
            <span className="text-[var(--text-tertiary)]">
              L{" "}
              <span className="text-[var(--text-secondary)]">
                {formatPrice(lastCandle.low, symbol)}
              </span>
            </span>
            <span className="text-[var(--text-tertiary)]">
              C{" "}
              <span
                className={cn(
                  "font-semibold",
                  lastCandle.close >= lastCandle.open
                    ? "text-[var(--buy-green)]"
                    : "text-[var(--sell-red)]"
                )}
              >
                {formatPrice(lastCandle.close, symbol)}
              </span>
            </span>
          </div>
        )}

        {/* ATR Z-Score Badge */}
        <div
          className={cn(
            "flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono font-semibold",
            "bg-[var(--surface-3)] border border-[var(--border-default)]",
            atrColor
          )}
        >
          <span className="text-[var(--text-muted)]">ATR</span>
          {atrZScore.toFixed(2)}x
        </div>
      </div>

      {/* ── Chart Canvas ── */}
      <div ref={containerRef} className="flex-1 min-h-0" />

      {/* ── Chart Footer ── */}
      <div className="flex items-center justify-between px-3 py-1 border-t border-[var(--border-subtle)] shrink-0">
        <span className="text-[10px] text-[var(--text-muted)] font-mono">
          {symbol} · {timeframe}
        </span>
        <button className="terminal-btn terminal-btn-ghost text-[10px] py-0.5 px-2">
          Analyze Chart
        </button>
      </div>
    </div>
  );
}
