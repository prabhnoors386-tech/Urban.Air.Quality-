export interface RateLimitConfig {
  limit: number;
  windowMs: number;
  maxBuckets?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxBuckets: number;

  constructor(config: RateLimitConfig) {
    this.limit = Math.max(1, config.limit);
    this.windowMs = Math.max(1000, config.windowMs);
    this.maxBuckets = config.maxBuckets ?? 2000;
  }

  check(key: string, now: number = Date.now()): RateLimitResult {
    this.pruneIfNeeded(now);

    const normalizedKey = key.trim() || "anonymous";
    const existing = this.buckets.get(normalizedKey);

    if (!existing || now >= existing.resetAt) {
      const resetAt = now + this.windowMs;
      this.buckets.set(normalizedKey, { count: 1, resetAt });
      return {
        allowed: true,
        limit: this.limit,
        remaining: Math.max(0, this.limit - 1),
        resetAt,
        retryAfterSeconds: 0,
      };
    }

    if (existing.count >= this.limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - now) / 1000)
      );
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        resetAt: existing.resetAt,
        retryAfterSeconds,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      limit: this.limit,
      remaining: Math.max(0, this.limit - existing.count),
      resetAt: existing.resetAt,
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }

  private pruneIfNeeded(now: number): void {
    if (this.buckets.size < this.maxBuckets) return;
    for (const [k, bucket] of this.buckets.entries()) {
      if (now >= bucket.resetAt) {
        this.buckets.delete(k);
      }
    }
    if (this.buckets.size >= this.maxBuckets) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }
  }
}

export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local-client";
}

export const locationRateLimiter = new InMemoryRateLimiter({
  limit: 60,
  windowMs: 60 * 1000,
});

export const calculateRateLimiter = new InMemoryRateLimiter({
  limit: 60,
  windowMs: 60 * 1000,
});

export const aiInsightsRateLimiter = new InMemoryRateLimiter({
  limit: 30,
  windowMs: 60 * 1000,
});
