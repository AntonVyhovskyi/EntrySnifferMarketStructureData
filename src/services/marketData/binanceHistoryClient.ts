import type { MarketConfig } from "../../config/marketConfig.js";
import type { Candle } from "../../types/candles.js";
import { logger } from "../../utils/logger.js";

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

export class BinanceFuturesHistoryClient {
  constructor(
    private readonly config: Pick<
      MarketConfig,
      "binanceFuturesRestBaseUrl" | "historyLimit"
    >
  ) {}

  async fetchKlines(
    symbol: string,
    interval: string,
    limit?: number
  ): Promise<Candle[]> {
    const fetchLimit = Math.min(
      limit ?? this.config.historyLimit,
      1500
    );
    const url = new URL(`${this.config.binanceFuturesRestBaseUrl}/fapi/v1/klines`);
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", interval);
    url.searchParams.set("limit", String(fetchLimit));

    const response = await fetch(url.toString());

    if (!response.ok) {
      const text = await response.text();
      logger.error("Binance klines fetch failed", {
        symbol,
        interval,
        status: response.status,
        body: text.slice(0, 200),
      });
      throw new Error(
        `Binance klines error ${response.status} for ${symbol} ${interval}`
      );
    }

    const rows = (await response.json()) as BinanceKlineRow[];

    return rows.map((row) => ({
      ts: row[0],
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      isClosed: true,
    }));
  }
}
