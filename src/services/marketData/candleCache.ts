import type { Candle, GetCandlesOptions } from "../../types/candles.js";
import type { MarketConfig } from "../../config/marketConfig.js";

type SymbolCache = Map<string, Candle[]>;

export class CandleCache {
  private readonly data = new Map<string, SymbolCache>();
  private readonly maxCandles: number;

  constructor(config: Pick<MarketConfig, "maxCandlesPerTimeframe">) {
    this.maxCandles = config.maxCandlesPerTimeframe;
  }

  private getOrCreateSymbolCache(symbol: string): SymbolCache {
    let symbolCache = this.data.get(symbol);
    if (!symbolCache) {
      symbolCache = new Map();
      this.data.set(symbol, symbolCache);
    }
    return symbolCache;
  }

  setCandles(symbol: string, timeframe: string, candles: Candle[]): void {
    const trimmed = candles.slice(-this.maxCandles);
    this.getOrCreateSymbolCache(symbol).set(timeframe, trimmed);
  }

  upsertCandle(symbol: string, timeframe: string, candle: Candle): void {
    const symbolCache = this.getOrCreateSymbolCache(symbol);
    let arr = symbolCache.get(timeframe);

    if (!arr) {
      arr = [candle];
      symbolCache.set(timeframe, arr);
      return;
    }

    if (arr.length === 0) {
      arr.push(candle);
    } else {
      const last = arr[arr.length - 1];
      if (last.ts === candle.ts) {
        arr[arr.length - 1] = candle;
      } else if (candle.ts > last.ts) {
        arr.push(candle);
      }
    }

    if (arr.length > this.maxCandles) {
      symbolCache.set(timeframe, arr.slice(-this.maxCandles));
    }
  }

  getCandles(
    symbol: string,
    timeframe: string,
    options?: GetCandlesOptions
  ): Candle[] {
    const arr = this.data.get(symbol)?.get(timeframe);
    if (!arr?.length) return [];

    let result = options?.closedOnly ? arr.filter((c) => c.isClosed) : [...arr];

    if (options?.limit !== undefined && options.limit > 0) {
      result = result.slice(-options.limit);
    }

    return result;
  }

  removeSymbol(symbol: string): void {
    this.data.delete(symbol);
  }

  removeTimeframe(symbol: string, timeframe: string): void {
    this.data.get(symbol)?.delete(timeframe);
  }

  clearSymbol(symbol: string): void {
    this.data.delete(symbol);
  }

  hasSymbol(symbol: string): boolean {
    return this.data.has(symbol);
  }

  getTimeframes(symbol: string): string[] {
    const symbolCache = this.data.get(symbol);
    if (!symbolCache) return [];
    return [...symbolCache.keys()];
  }

  getCurrentPrice(symbol: string): number | null {
    const priority = ["1m", "5m", "15m", "1h", "4h", "1d"];
    const symbolCache = this.data.get(symbol);
    if (!symbolCache) return null;

    for (const tf of priority) {
      const candles = symbolCache.get(tf);
      if (candles?.length) {
        return candles[candles.length - 1].close;
      }
    }

    for (const candles of symbolCache.values()) {
      if (candles.length) return candles[candles.length - 1].close;
    }

    return null;
  }

  getStatus(): Record<string, Record<string, number>> {
    const status: Record<string, Record<string, number>> = {};
    for (const [symbol, tfMap] of this.data) {
      status[symbol] = {};
      for (const [tf, candles] of tfMap) {
        status[symbol][tf] = candles.length;
      }
    }
    return status;
  }
}
