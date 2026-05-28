import type { SymbolInfo, SymbolStatus, WsConnectionStatus } from "../../types/market.js";
import type { BinanceKlineWs } from "./binanceKlineWs.js";
import type { CandleCache } from "./candleCache.js";

export interface ManagedSymbol {
  symbol: string;
  status: SymbolStatus;
  timeframes: string[];
  error?: string;
  wsConnections: Map<string, BinanceKlineWs>;
}

export class SymbolManager {
  private readonly symbols = new Map<string, ManagedSymbol>();

  has(symbol: string): boolean {
    return this.symbols.has(symbol);
  }

  count(): number {
    return this.symbols.size;
  }

  get(symbol: string): ManagedSymbol | undefined {
    return this.symbols.get(symbol);
  }

  create(symbol: string, timeframes: string[]): ManagedSymbol {
    const entry: ManagedSymbol = {
      symbol,
      status: "loading",
      timeframes,
      wsConnections: new Map(),
    };
    this.symbols.set(symbol, entry);
    return entry;
  }

  setStatus(symbol: string, status: SymbolStatus, error?: string): void {
    const entry = this.symbols.get(symbol);
    if (!entry) return;
    entry.status = status;
    entry.error = error;
  }

  remove(symbol: string): boolean {
    return this.symbols.delete(symbol);
  }

  list(): ManagedSymbol[] {
    return [...this.symbols.values()];
  }

  toSymbolInfo(symbol: string, cache: CandleCache): SymbolInfo | null {
    const entry = this.symbols.get(symbol);
    if (!entry) return null;

    const loadedCandles: Record<string, number> = {};
    const ws: Record<string, WsConnectionStatus> = {};

    for (const tf of entry.timeframes) {
      loadedCandles[tf] = cache.getCandles(symbol, tf).length;
      const conn = entry.wsConnections.get(tf);
      ws[tf] = conn?.getStatus() ?? "closed";
    }

    return {
      symbol: entry.symbol,
      status: entry.status,
      timeframes: entry.timeframes,
      latestPrice: cache.getCurrentPrice(symbol),
      loadedCandles,
      ws,
      error: entry.error,
    };
  }
}
