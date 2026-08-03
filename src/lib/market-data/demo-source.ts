// ============================================================================
// TradOS — Demo Candle Generator
// Produces realistic synthetic OHLC data for development/demo mode
// Abstracted behind an interface for easy swap to live WebSocket feed
// ============================================================================

import type { Candle, Instrument, ChartTimeframe } from "@/types";

// ────────────────────────────────────────────────────────────────────────────
// Market Data Source Interface (swap demo → live without touching UI)
// ────────────────────────────────────────────────────────────────────────────

export interface MarketDataSource {
  /** Generate initial history for a symbol/timeframe */
  getHistory(
    symbol: Instrument,
    timeframe: ChartTimeframe,
    count: number
  ): Candle[];

  /** Start streaming live candle updates */
  subscribe(
    symbol: Instrument,
    timeframe: ChartTimeframe,
    onCandle: (candle: Candle) => void
  ): () => void; // returns unsubscribe function
}

// ────────────────────────────────────────────────────────────────────────────
// Instrument Price Configs
// ────────────────────────────────────────────────────────────────────────────

interface InstrumentConfig {
  basePrice: number;
  /** Average True Range as fraction of price */
  atrPct: number;
  /** Pip size for the instrument */
  pipSize: number;
  /** Typical spread in pips */
  spreadPips: number;
}

const INSTRUMENT_CONFIGS: Record<Instrument, InstrumentConfig> = {
  XAUUSD: { basePrice: 2650, atrPct: 0.008, pipSize: 0.01, spreadPips: 25 },
  XAGUSD: { basePrice: 31.5, atrPct: 0.012, pipSize: 0.001, spreadPips: 3 },
  GBPUSD: { basePrice: 1.272, atrPct: 0.005, pipSize: 0.0001, spreadPips: 1.5 },
  EURUSD: { basePrice: 1.085, atrPct: 0.004, pipSize: 0.0001, spreadPips: 1.2 },
  NVIDIA: { basePrice: 135, atrPct: 0.025, pipSize: 0.01, spreadPips: 5 },
  TESLA:  { basePrice: 265, atrPct: 0.028, pipSize: 0.01, spreadPips: 8 },
  UK100:  { basePrice: 8450, atrPct: 0.007, pipSize: 0.01, spreadPips: 100 },
};

// ────────────────────────────────────────────────────────────────────────────
// Timeframe → seconds mapping
// ────────────────────────────────────────────────────────────────────────────

const TF_SECONDS: Record<ChartTimeframe, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1D": 86400,
};

// ────────────────────────────────────────────────────────────────────────────
// Random Utilities
// ────────────────────────────────────────────────────────────────────────────

/** Box-Muller transform for normal distribution */
function randn(): number {
  const u1 = Math.random();
  const u2 = Math.random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Random walk with mean-reversion */
function nextPrice(
  current: number,
  config: InstrumentConfig,
  tfSeconds: number
): number {
  // Scale volatility by sqrt of time
  const timeScale = Math.sqrt(tfSeconds / 3600);
  const volatility = config.basePrice * config.atrPct * timeScale * 0.25;

  // Mean-reversion factor (pulls toward basePrice)
  const reversion = (config.basePrice - current) * 0.002;

  return current + randn() * volatility + reversion;
}

/** Generate a single candle from a starting price */
function generateCandle(
  open: number,
  config: InstrumentConfig,
  tfSeconds: number,
  timestamp: number
): Candle {
  const steps = 10;
  let price = open;
  let high = open;
  let low = open;

  for (let i = 0; i < steps; i++) {
    price = nextPrice(price, config, tfSeconds / steps);
    high = Math.max(high, price);
    low = Math.min(low, price);
  }

  const close = price;
  const volume = Math.round(100 + Math.random() * 900);

  // Round to instrument precision
  const precision = config.pipSize < 0.001 ? 5 : config.pipSize < 0.1 ? 2 : 2;
  const factor = Math.pow(10, precision);

  return {
    time: timestamp,
    open: Math.round(open * factor) / factor,
    high: Math.round(high * factor) / factor,
    low: Math.round(low * factor) / factor,
    close: Math.round(close * factor) / factor,
    volume,
  };
}

// ────────────────────────────────────────────────────────────────────────────
// Demo Data Source Implementation
// ────────────────────────────────────────────────────────────────────────────

export class DemoMarketDataSource implements MarketDataSource {
  private intervals = new Map<string, ReturnType<typeof setInterval>>();

  getHistory(
    symbol: Instrument,
    timeframe: ChartTimeframe,
    count: number = 200
  ): Candle[] {
    const config = INSTRUMENT_CONFIGS[symbol];
    const tfSec = TF_SECONDS[timeframe];
    const now = Math.floor(Date.now() / 1000);

    const candles: Candle[] = [];
    let price = config.basePrice * (0.98 + Math.random() * 0.04);

    for (let i = count - 1; i >= 0; i--) {
      const timestamp = now - i * tfSec;
      const candle = generateCandle(price, config, tfSec, timestamp);
      candles.push(candle);
      price = candle.close;
    }

    return candles;
  }

  subscribe(
    symbol: Instrument,
    timeframe: ChartTimeframe,
    onCandle: (candle: Candle) => void
  ): () => void {
    const config = INSTRUMENT_CONFIGS[symbol];
    const tfSec = TF_SECONDS[timeframe];
    const key = `${symbol}-${timeframe}`;

    // Clear any existing subscription for this key
    const existing = this.intervals.get(key);
    if (existing) clearInterval(existing);

    // Get current price from a seed candle
    let currentPrice = config.basePrice;

    // Track the running bar so we update-in-place within a bar
    let currentBarTime = 0;
    let currentBar: Candle | null = null;

    // Update every 1-3 seconds depending on timeframe
    const updateInterval = Math.max(1000, Math.min(3000, tfSec * 10));

    const interval = setInterval(() => {
      const now = Math.floor(Date.now() / 1000);
      // Align to timeframe boundary
      const barTime = now - (now % tfSec);

      if (barTime !== currentBarTime) {
        // New bar — start fresh
        currentBarTime = barTime;
        const newPrice = nextPrice(currentPrice, config, tfSec / 10);
        currentBar = {
          time: barTime,
          open: newPrice,
          high: newPrice,
          low: newPrice,
          close: newPrice,
          volume: Math.round(100 + Math.random() * 900),
        };
        currentPrice = newPrice;
      } else if (currentBar) {
        // Same bar — evolve the price, update high/low/close
        const newPrice = nextPrice(currentPrice, config, tfSec / 10);
        currentBar = {
          ...currentBar,
          high: Math.max(currentBar.high, newPrice),
          low: Math.min(currentBar.low, newPrice),
          close: newPrice,
          volume: (currentBar.volume ?? 0) + Math.round(Math.random() * 50),
        };
        currentPrice = newPrice;
      }

      if (currentBar) {
        onCandle(currentBar);
      }
    }, updateInterval);

    this.intervals.set(key, interval);

    // Return unsubscribe function
    return () => {
      clearInterval(interval);
      this.intervals.delete(key);
    };
  }

  /** Clean up all subscriptions */
  destroy(): void {
    for (const interval of this.intervals.values()) {
      clearInterval(interval);
    }
    this.intervals.clear();
  }
}

// ────────────────────────────────────────────────────────────────────────────
// ATR Z-Score Calculator (used for the chart badge)
// ────────────────────────────────────────────────────────────────────────────

export function calculateAtrZScore(candles: Candle[], period: number = 14): number {
  if (candles.length < period + 5) return 1.0;

  // Compute ATR for each candle
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const high = candles[i].high;
    const low = candles[i].low;
    const prevClose = candles[i - 1].close;
    const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    trs.push(tr);
  }

  // Current ATR (last `period` true ranges)
  const recentTrs = trs.slice(-period);
  const currentAtr = recentTrs.reduce((s, v) => s + v, 0) / recentTrs.length;

  // Historical ATR baseline (all TRs except last `period`)
  const historicalTrs = trs.slice(0, -period);
  if (historicalTrs.length < 5) return 1.0;

  const historicalMean = historicalTrs.reduce((s, v) => s + v, 0) / historicalTrs.length;

  if (historicalMean === 0) return 1.0;
  return Math.round((currentAtr / historicalMean) * 1000) / 1000;
}
