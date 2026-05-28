import { marketConfig } from "../../config/marketConfig.js";
import type { MarketStructureResult } from "./types.js";

interface CacheEntry {
  value: MarketStructureResult;
  expiresAt: number;
}

const MAX_ENTRIES = 1000;

class TtlMap {
  private readonly store = new Map<string, CacheEntry>();
  constructor(private readonly ttlMs: number) {}

  get(key: string): MarketStructureResult | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: MarketStructureResult): void {
    if (this.store.size >= MAX_ENTRIES) {
      const first = this.store.keys().next().value;
      if (first !== undefined) this.store.delete(first);
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    return this.store.size;
  }

  ttl(): number {
    return this.ttlMs;
  }
}

export const marketStructureCache = new TtlMap(
  marketConfig.marketStructureCacheTtlMs
);

export function buildCacheKey(
  symbol: string,
  timeframe: string,
  lastClosedTs: number | null
): string {
  return `${symbol}:${timeframe}:${lastClosedTs ?? 0}`;
}
