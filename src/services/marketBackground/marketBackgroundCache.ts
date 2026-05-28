import type { CachedMarketBackground } from "./types.js";

class MarketBackgroundCacheStore {
  private entry: CachedMarketBackground | null = null;

  get(): CachedMarketBackground | null {
    return this.entry;
  }

  set(value: CachedMarketBackground): void {
    this.entry = value;
  }

  hasData(): boolean {
    return this.entry !== null;
  }

  getAgeMs(now: number = Date.now()): number | null {
    if (!this.entry) return null;
    return now - this.entry.meta.generatedAt;
  }
}

export const marketBackgroundCache = new MarketBackgroundCacheStore();
