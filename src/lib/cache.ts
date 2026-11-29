export const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const DEFAULT_MAX_CACHE_ENTRIES = 250;

interface CacheEntry<T> {
  value: T;
  createdAt: number;
  expiresAt: number;
}

export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;

  constructor(
    defaultTtlMs: number = DEFAULT_CACHE_TTL_MS,
    maxEntries: number = DEFAULT_MAX_CACHE_ENTRIES
  ) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string, now: number = Date.now()): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;

    if (now >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }

    return entry.value;
  }

  has(key: string, now: number = Date.now()): boolean {
    return this.get(key, now) !== undefined;
  }

  set(
    key: string,
    value: T,
    ttlMs: number = this.defaultTtlMs,
    now: number = Date.now()
  ): void {
    this.pruneExpired(now);

    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }

    this.store.set(key, {
      value,
      createdAt: now,
      expiresAt: now + Math.max(1, ttlMs),
    });
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  size(now: number = Date.now()): number {
    this.pruneExpired(now);
    return this.store.size;
  }

  pruneExpired(now: number = Date.now()): number {
    let removed = 0;
    for (const [key, entry] of this.store.entries()) {
      if (now >= entry.expiresAt) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

export const telemetryCache = new TtlCache<unknown>(DEFAULT_CACHE_TTL_MS, 200);
export const nominatimCache = new TtlCache<unknown>(DEFAULT_CACHE_TTL_MS, 300);
export const openAqCache = new TtlCache<unknown>(DEFAULT_CACHE_TTL_MS, 300);
