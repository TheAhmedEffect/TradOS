// ============================================================================
// TradOS — Utility Functions
// ============================================================================

import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Format a number with fixed decimals, respecting instrument precision.
 */
export function formatPrice(price: number, symbol: string): string {
  const precision = ["XAUUSD", "XAGUSD", "UK100", "NVIDIA", "TESLA"].includes(symbol)
    ? 2
    : 5;
  return price.toFixed(precision);
}

/**
 * Format currency values.
 */
export function formatCurrency(value: number, currency: string = "USD"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/**
 * Format a percentage with optional decimal places.
 */
export function formatPct(value: number, decimals: number = 1): string {
  return `${(value * 100).toFixed(decimals)}%`;
}
