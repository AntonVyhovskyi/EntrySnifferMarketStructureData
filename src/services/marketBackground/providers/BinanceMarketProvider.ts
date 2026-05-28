import type { MarketConfig } from "../../../config/marketConfig.js";
import {
  CRYPTO_BACKGROUND_SYMBOLS,
  type BackgroundSymbol,
} from "../../../config/marketBackgroundConfig.js";
import type { Candle } from "../../../types/candles.js";
import { logger } from "../../../utils/logger.js";
import type {
  MarketProvider,
  ProviderCandlesResult,
  ProviderQuote,
} from "./MarketProvider.js";

type BinanceKlineRow = [
  number,
  string,
  string,
  string,
  string,
  string,
  number,
  ...unknown[]
];

interface Binance24hrTicker {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
  closeTime: number;
}

const TF_MAP: Record<string, string> = {
  "5m": "5m",
  "15m": "15m",
  "1h": "1h",
  "4h": "4h",
  "1d": "1d",
};

export class BinanceMarketProvider implements MarketProvider {
  readonly name = "binance";

  constructor(
    private readonly config: Pick<MarketConfig, "binanceFuturesRestBaseUrl">
  ) {}

  supports(symbol: BackgroundSymbol): boolean {
    return (CRYPTO_BACKGROUND_SYMBOLS as readonly string[]).includes(symbol);
  }

  async fetchQuote(symbol: BackgroundSymbol): Promise<ProviderQuote> {
    const url = new URL(
      `${this.config.binanceFuturesRestBaseUrl}/fapi/v1/ticker/24hr`
    );
    url.searchParams.set("symbol", symbol);

    const response = await fetch(url.toString());
    if (!response.ok) {
      throw new Error(`Binance 24hr ticker ${response.status} for ${symbol}`);
    }

    const row = (await response.json()) as Binance24hrTicker;
    return {
      symbol,
      price: Number(row.lastPrice),
      changePct24h: Number(row.priceChangePercent),
      high: Number(row.highPrice),
      low: Number(row.lowPrice),
      volume: Number(row.volume),
      updatedAt: row.closeTime || Date.now(),
    };
  }

  async fetchCandles(
    symbol: BackgroundSymbol,
    timeframe: string,
    limit: number
  ): Promise<ProviderCandlesResult> {
    const interval = TF_MAP[timeframe] ?? timeframe;
    const fetchLimit = Math.min(limit, 1500);
    const url = new URL(
      `${this.config.binanceFuturesRestBaseUrl}/fapi/v1/klines`
    );
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", interval);
    url.searchParams.set("limit", String(fetchLimit));

    const response = await fetch(url.toString());
    if (!response.ok) {
      const text = await response.text();
      logger.error("Binance background klines failed", {
        symbol,
        interval,
        status: response.status,
        body: text.slice(0, 200),
      });
      throw new Error(
        `Binance klines ${response.status} for ${symbol} ${interval}`
      );
    }

    const rows = (await response.json()) as BinanceKlineRow[];
    const candles: Candle[] = rows.map((row) => ({
      ts: row[0],
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      isClosed: true,
    }));

    return {
      symbol,
      timeframe,
      candles,
      dataSource: "binance_futures",
      isMock: false,
    };
  }
}
