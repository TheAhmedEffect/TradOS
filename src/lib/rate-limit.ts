// ============================================================================
// TradOS — In-Memory Rate Limiter
// Sliding-window limiter for API routes.
//
// SCOPE: process-local. State resets on cold start and is not shared across
// serverless instances, so a distributed attacker can exceed the nominal limit.
// This is accepted for pre-deployment development; Phase 8 replaces this with
// a shared store (Redis) before production traffic.
// ============================================================================

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

/** Hard cap on tracked keys, to bound memory if keys are ever attacker-controlled. */
const MAX_TRACKED_KEYS = 10_000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Epoch ms at which the oldest request leaves the window. */
  resetAt: number;
}

/**
 * Check and record a request against a sliding window.
 * Call once per request; it records the hit when allowed.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;

  // Opportunistic eviction of fully-expired buckets.
  if (buckets.size > MAX_TRACKED_KEYS) {
    for (const [k, b] of buckets) {
      const last = b.timestamps[b.timestamps.length - 1];
      if (last === undefined || last <= cutoff) buckets.delete(k);
    }
  }

  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(key, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetAt: bucket.timestamps[0] + windowMs,
    };
  }

  bucket.timestamps.push(now);
  return {
    allowed: true,
    remaining: maxRequests - bucket.timestamps.length,
    resetAt: now + windowMs,
  };
}

/** Test helper — clears all state. */
export function __resetRateLimitState() {
  buckets.clear();
}
