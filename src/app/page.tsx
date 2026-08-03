// ============================================================================
// TradOS — Main Terminal Page
// 3-column layout: Chart (45%) | Trade Setup | Risk Terminal
// ============================================================================

"use client";

import { useEffect } from "react";
import { Header } from "@/components/layout/Header";
import { LightweightChart } from "@/components/charts/LightweightChart";
import { TradeSetup } from "@/components/trading/TradeSetup";
import { SessionMonitor } from "@/components/trading/SessionMonitor";
import { RiskTerminal } from "@/components/ai/RiskTerminal";
import { ConversationalAI } from "@/components/ai/ConversationalAI";
import { useTradeStore } from "@/lib/store/useTradeStore";
import {
  DemoMarketDataSource,
  calculateAtrZScore,
} from "@/lib/market-data/demo-source";

const demoSource = new DemoMarketDataSource();

export default function TerminalPage() {
  const symbol = useTradeStore((s) => s.symbol);
  const timeframe = useTradeStore((s) => s.timeframe);
  const setCandles = useTradeStore((s) => s.setCandles);
  const appendCandle = useTradeStore((s) => s.appendCandle);
  const setAtrZScore = useTradeStore((s) => s.setAtrZScore);
  const setEntryPrice = useTradeStore((s) => s.setEntryPrice);
  const isCoachOpen = useTradeStore((s) => s.isCoachOpen);

  // Hydrate chart on mount and when symbol/timeframe changes
  useEffect(() => {
    const history = demoSource.getHistory(symbol, timeframe, 200);
    setCandles(history);

    // Set entry price to latest close
    if (history.length > 0) {
      setEntryPrice(history[history.length - 1].close);
    }

    // Compute initial ATR z-score
    const zScore = calculateAtrZScore(history);
    setAtrZScore(zScore);

    // Subscribe to live updates
    const unsubscribe = demoSource.subscribe(symbol, timeframe, (candle) => {
      appendCandle(candle);
    });

    return () => {
      unsubscribe();
    };
  }, [symbol, timeframe, setCandles, appendCandle, setAtrZScore, setEntryPrice]);

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      {/* ── Header ── */}
      <Header />

      {/* ── Terminal Grid: Chart 45%, Setup and Risk split remaining 55% ── */}
      <div className="flex-1 grid grid-cols-[45%_1fr_1fr] gap-[1px] bg-[var(--border-subtle)] min-h-0">

        {/* ═══ LEFT COLUMN — Chart & TA ═══ */}
        <div className="bg-[var(--surface-1)] flex flex-col min-h-0">
          <LightweightChart />
        </div>

        {/* ═══ MIDDLE COLUMN — Trade Setup & Session ═══ */}
        <div className="bg-[var(--surface-0)] flex flex-col min-h-0 overflow-y-auto">
          <TradeSetup />
          <SessionMonitor />
        </div>

        {/* ═══ RIGHT COLUMN — Risk Terminal & Coach ═══ */}
        <div className="bg-[var(--surface-0)] flex flex-col min-h-0">
          <div className={`flex-1 flex flex-col min-h-0 ${isCoachOpen ? "hidden" : ""}`}>
            <RiskTerminal />
          </div>
          <div className={`flex-1 flex flex-col min-h-0 ${isCoachOpen ? "" : "hidden"}`}>
            <ConversationalAI />
          </div>
        </div>
      </div>
    </div>
  );
}
