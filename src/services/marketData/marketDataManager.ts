import type { MarketConfig } from "../../config/marketConfig.js";
import type { Candle, GetCandlesOptions } from "../../types/candles.js";
import type { SymbolInfo } from "../../types/market.js";
import { logger } from "../../utils/logger.js";
import {
  isAllowedTimeframe,
  isValidSymbol,
  normalizeSymbol,
  validateTimeframes,
} from "../../utils/validation.js";
import { BinanceFuturesHistoryClient } from "./binanceHistoryClient.js";
import { BinanceKlineWs } from "./binanceKlineWs.js";
import { CandleCache } from "./candleCache.js";
import { SymbolManager } from "./symbolManager.js";

export class MarketDataManager {
  readonly cache: CandleCache;
  private readonly historyClient: BinanceFuturesHistoryClient;
  private readonly symbolManager: SymbolManager;

  constructor(private readonly config: MarketConfig) {
    this.cache = new CandleCache(config);
    this.historyClient = new BinanceFuturesHistoryClient(config);
    this.symbolManager = new SymbolManager();
  }

  async startStartupSymbols(): Promise<void> {
    for (const raw of this.config.startupSymbols) {
      const symbol = normalizeSymbol(raw);
      if (!isValidSymbol(symbol)) {
        logger.warn("Skipping invalid startup symbol", { symbol: raw });
        continue;
      }
      try {
        await this.addSymbol(symbol);
      } catch (err) {
        logger.error("Failed to start startup symbol", {
          symbol,
          error: String(err),
        });
      }
    }
  }

  hasSymbol(symbol: string): boolean {
    return this.symbolManager.has(symbol);
  }

  getSymbols(): SymbolInfo[] {
    return this.symbolManager
      .list()
      .map((e) => this.symbolManager.toSymbolInfo(e.symbol, this.cache)!)
      .filter(Boolean);
  }

  getSymbol(symbol: string): SymbolInfo | null {
    return this.symbolManager.toSymbolInfo(symbol, this.cache);
  }

  getStatus() {
    return {
      activeSymbols: this.symbolManager.count(),
      cacheStatus: this.cache.getStatus(),
    };
  }

  getCandles(
    symbol: string,
    timeframe: string,
    options?: GetCandlesOptions
  ): Candle[] {
    return this.cache.getCandles(symbol, timeframe, options);
  }

  getCurrentPrice(symbol: string): number | null {
    return this.cache.getCurrentPrice(symbol);
  }

  async addSymbol(
    rawSymbol: string,
    timeframes?: string[]
  ): Promise<SymbolInfo> {
    const symbol = normalizeSymbol(rawSymbol);

    if (!isValidSymbol(symbol)) {
      throw new Error(
        `Invalid symbol: ${symbol}. Use uppercase letters/numbers (e.g. BTCUSDT, SOLUSDT)`
      );
    }

    if (this.symbolManager.has(symbol)) {
      const err = new Error(`Symbol ${symbol} is already monitored`);
      (err as Error & { statusCode: number }).statusCode = 409;
      throw err;
    }

    if (this.symbolManager.count() >= this.config.maxActiveSymbols) {
      const err = new Error(
        `Maximum active symbols reached (${this.config.maxActiveSymbols})`
      );
      (err as Error & { statusCode: number }).statusCode = 400;
      throw err;
    }

    const tfResult = validateTimeframes(
      timeframes,
      this.config.defaultTimeframes
    );
    if (!tfResult.ok) {
      throw new Error(tfResult.message);
    }

    const entry = this.symbolManager.create(symbol, tfResult.timeframes);

    try {
      await this.loadHistoryAndStartWs(symbol, entry);
      this.symbolManager.setStatus(symbol, "running");
      logger.info("Symbol added", {
        symbol,
        timeframes: tfResult.timeframes,
        loaded: entry.timeframes.map((tf) => ({
          tf,
          count: this.cache.getCandles(symbol, tf).length,
        })),
      });
    } catch (err) {
      await this.stopSymbolWs(symbol);
      this.cache.removeSymbol(symbol);
      this.symbolManager.remove(symbol);
      throw err;
    }

    return this.symbolManager.toSymbolInfo(symbol, this.cache)!;
  }

  async removeSymbol(rawSymbol: string): Promise<void> {
    const symbol = normalizeSymbol(rawSymbol);
    const entry = this.symbolManager.get(symbol);
    if (!entry) {
      const err = new Error(`Symbol ${symbol} is not monitored`);
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }

    entry.status = "stopping";
    await this.stopSymbolWs(symbol);
    this.cache.removeSymbol(symbol);
    this.symbolManager.remove(symbol);

    logger.info("Symbol removed", { symbol });
  }

  async reloadSymbol(rawSymbol: string): Promise<SymbolInfo> {
    const symbol = normalizeSymbol(rawSymbol);
    const entry = this.symbolManager.get(symbol);
    if (!entry) {
      const err = new Error(`Symbol ${symbol} is not monitored`);
      (err as Error & { statusCode: number }).statusCode = 404;
      throw err;
    }

    entry.status = "loading";
    await this.stopSymbolWs(symbol);
    this.cache.clearSymbol(symbol);

    await this.loadHistoryAndStartWs(symbol, entry);
    entry.status = "running";

    logger.info("Symbol reloaded", { symbol });

    return this.symbolManager.toSymbolInfo(symbol, this.cache)!;
  }

  private async loadHistoryAndStartWs(
    symbol: string,
    entry: import("./symbolManager.js").ManagedSymbol
  ): Promise<void> {
    for (const tf of entry.timeframes) {
      if (!isAllowedTimeframe(tf)) continue;

      const candles = await this.historyClient.fetchKlines(
        symbol,
        tf,
        this.config.historyLimit
      );
      this.cache.setCandles(symbol, tf, candles);
      logger.info("History loaded", {
        symbol,
        timeframe: tf,
        count: candles.length,
      });

      this.startWs(symbol, tf, entry);
    }
  }

  private startWs(
    symbol: string,
    timeframe: string,
    entry: import("./symbolManager.js").ManagedSymbol
  ): void {
    const existing = entry.wsConnections.get(timeframe);
    existing?.stop();

    const ws = new BinanceKlineWs(
      symbol,
      timeframe,
      this.config,
      (candle) => {
        try {
          this.cache.upsertCandle(symbol, timeframe, candle);
        } catch (err) {
          logger.error("Candle upsert failed", {
            symbol,
            timeframe,
            error: String(err),
          });
        }
      }
    );

    entry.wsConnections.set(timeframe, ws);
    ws.start();
  }

  private async stopSymbolWs(symbol: string): Promise<void> {
    const entry = this.symbolManager.get(symbol);
    if (!entry) return;

    for (const [tf, ws] of entry.wsConnections) {
      ws.stop();
      logger.info("WebSocket stopped for symbol", { symbol, timeframe: tf });
    }
    entry.wsConnections.clear();
  }
}
