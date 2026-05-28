import type { MarketBackgroundConfig } from "../../../config/marketBackgroundConfig.js";
import {
  MACRO_BACKGROUND_SYMBOLS,
  type BackgroundSymbol,
} from "../../../config/marketBackgroundConfig.js";
import type { Candle } from "../../../types/candles.js";
import { logger } from "../../../utils/logger.js";
import type {
  MarketProvider,
  ProviderCandlesResult,
  ProviderQuote,
} from "./MarketProvider.js";
import { MockMacroProvider } from "./MockMacroProvider.js";

/** Stooq symbol codes (REST CSV, no API key). */
const STOOQ_SYMBOL: Record<string, string> = {
  XAUUSD: "xauusd",
  WTI: "cl.f",
  EURUSD: "eurusd",
  SP500: "^spx",
};

const STOOQ_INTERVAL: Record<string, string> = {
  "5m": "5",
  "15m": "15",
  "1h": "60",
  "4h": "240",
  "1d": "d",
};

/**
 * Macro provider: tries Stooq REST CSV first, then optional external API URL,
 * then falls back to MockMacroProvider.
 *
 * To connect Polygon / TwelveData later, set:
 *   MACRO_PROVIDER=external
 *   MACRO_API_BASE_URL=https://api.polygon.io/...
 *   MACRO_API_KEY=your_key
 */
export class ExternalMacroProvider implements MarketProvider {
  readonly name = "macro";
  private readonly fallback = new MockMacroProvider();

  constructor(private readonly config: MarketBackgroundConfig) {}

  supports(symbol: BackgroundSymbol): boolean {
    return (MACRO_BACKGROUND_SYMBOLS as readonly string[]).includes(symbol);
  }

  async fetchQuote(symbol: BackgroundSymbol): Promise<ProviderQuote> {
    const candles = await this.fetchCandles(symbol, "1h", 48);
    const list = candles.candles;
    const last = list[list.length - 1];
    const first = list[0];
    const changePct =
      first && last && first.close > 0
        ? ((last.close - first.close) / first.close) * 100
        : null;

    return {
      symbol,
      price: last.close,
      changePct24h: changePct,
      high: Math.max(...list.map((c) => c.high)),
      low: Math.min(...list.map((c) => c.low)),
      volume: list.reduce((s, c) => s + c.volume, 0),
      updatedAt: last.ts,
    };
  }

  async fetchCandles(
    symbol: BackgroundSymbol,
    timeframe: string,
    limit: number
  ): Promise<ProviderCandlesResult> {
    if (this.config.macroProvider === "mock") {
      return this.fallback.fetchCandles(symbol, timeframe, limit);
    }

    if (
      this.config.macroProvider === "external" &&
      this.config.macroApiBaseUrl
    ) {
      try {
        return await this.fetchFromExternalApi(symbol, timeframe, limit);
      } catch (err) {
        logger.warn("External macro API failed, using fallback", {
          symbol,
          error: String(err),
        });
      }
    }

    if (this.config.macroProvider === "stooq") {
      try {
        return await this.fetchFromStooq(symbol, timeframe, limit);
      } catch (err) {
        logger.warn("Stooq fetch failed, using mock fallback", {
          symbol,
          error: String(err),
        });
      }
    }

    const mock = await this.fallback.fetchCandles(symbol, timeframe, limit);
    return { ...mock, dataSource: "fallback", isMock: true };
  }

  private async fetchFromStooq(
    symbol: BackgroundSymbol,
    timeframe: string,
    limit: number
  ): Promise<ProviderCandlesResult> {
    const stooqSym = STOOQ_SYMBOL[symbol];
    const interval = STOOQ_INTERVAL[timeframe] ?? "60";
    if (!stooqSym) {
      throw new Error(`No Stooq mapping for ${symbol}`);
    }

    const url = new URL(`https://stooq.com/q/d/l/`);
    url.searchParams.set("s", stooqSym);
    url.searchParams.set("i", interval);
    url.searchParams.set("f", "sd2t2ohlcv");
    url.searchParams.set("h", "");
    url.searchParams.set("e", "csv");
    if (this.config.stooqApiKey) {
      url.searchParams.set("apikey", this.config.stooqApiKey);
    }

    const response = await fetch(url.toString(), {
      headers: { "User-Agent": "EntrySniffer/1.0" },
    });

    if (!response.ok) {
      throw new Error(`Stooq HTTP ${response.status}`);
    }

    const text = await response.text();
    const candles = this.parseStooqCsv(text).slice(-limit);

    if (candles.length < 20) {
      throw new Error(`Stooq returned insufficient candles for ${symbol}`);
    }

    return {
      symbol,
      timeframe,
      candles,
      dataSource: "stooq",
      isMock: false,
    };
  }

  private parseStooqCsv(text: string): Candle[] {
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) return [];

    const candles: Candle[] = [];
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(",");
      if (parts.length < 6) continue;

      const dateStr = parts[0];
      const timeStr = parts[1] ?? "000000";
      const ts = this.parseStooqTs(dateStr, timeStr);
      const open = Number(parts[2]);
      const high = Number(parts[3]);
      const low = Number(parts[4]);
      const close = Number(parts[5]);
      const volume = Number(parts[6] ?? "0");

      if (!Number.isFinite(close) || close <= 0) continue;

      candles.push({
        ts,
        open,
        high,
        low,
        close,
        volume: Number.isFinite(volume) ? volume : 0,
        isClosed: true,
      });
    }

    return candles.sort((a, b) => a.ts - b.ts);
  }

  private parseStooqTs(dateStr: string, timeStr: string): number {
    const y = Number(dateStr.slice(0, 4));
    const m = Number(dateStr.slice(4, 6)) - 1;
    const d = Number(dateStr.slice(6, 8));
    const hh = Number(timeStr.slice(0, 2)) || 0;
    const mm = Number(timeStr.slice(2, 4)) || 0;
    return Date.UTC(y, m, d, hh, mm);
  }

  /**
   * Placeholder for Polygon / TwelveData / Yahoo adapters.
   * Implement provider-specific parsing when MACRO_API_BASE_URL is set.
   */
  private async fetchFromExternalApi(
    symbol: BackgroundSymbol,
    timeframe: string,
    limit: number
  ): Promise<ProviderCandlesResult> {
    const base = this.config.macroApiBaseUrl!;
    const url = new URL(`${base.replace(/\/$/, "")}/candles`);
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("timeframe", timeframe);
    url.searchParams.set("limit", String(limit));

    const headers: Record<string, string> = {};
    if (this.config.macroApiKey) {
      headers.Authorization = `Bearer ${this.config.macroApiKey}`;
    }

    const response = await fetch(url.toString(), { headers });
    if (!response.ok) {
      throw new Error(`External macro API ${response.status}`);
    }

    const body = (await response.json()) as {
      candles: Array<{
        ts: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volume?: number;
      }>;
    };

    const candles: Candle[] = body.candles.map((c) => ({
      ts: c.ts,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume ?? 0,
      isClosed: true,
    }));

    return {
      symbol,
      timeframe,
      candles,
      dataSource: "external",
      isMock: false,
    };
  }
}
