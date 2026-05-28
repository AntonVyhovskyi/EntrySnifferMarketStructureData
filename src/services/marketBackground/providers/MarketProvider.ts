import type { BackgroundSymbol } from "../../../config/marketBackgroundConfig.js";
import type { Candle } from "../../../types/candles.js";
import type { DataSourceKind } from "../types.js";

export interface ProviderQuote {
  symbol: BackgroundSymbol;
  price: number;
  changePct24h: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  updatedAt: number;
}

export interface ProviderCandlesResult {
  symbol: BackgroundSymbol;
  timeframe: string;
  candles: Candle[];
  dataSource: DataSourceKind;
  isMock: boolean;
}

export interface MarketProvider {
  readonly name: string;
  supports(symbol: BackgroundSymbol): boolean;
  fetchQuote(symbol: BackgroundSymbol): Promise<ProviderQuote>;
  fetchCandles(
    symbol: BackgroundSymbol,
    timeframe: string,
    limit: number
  ): Promise<ProviderCandlesResult>;
}
