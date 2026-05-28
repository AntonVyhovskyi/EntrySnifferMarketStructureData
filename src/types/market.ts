export type SymbolStatus = "loading" | "running" | "error" | "stopping";
export type WsConnectionStatus =
  | "connecting"
  | "open"
  | "closed"
  | "error";

export interface SymbolInfo {
  symbol: string;
  status: SymbolStatus;
  timeframes: string[];
  latestPrice: number | null;
  loadedCandles: Record<string, number>;
  ws: Record<string, WsConnectionStatus>;
  error?: string;
}

export interface SymbolsListResponse {
  symbols: SymbolInfo[];
}

export interface CandlesResponse {
  symbol: string;
  timeframe: string;
  count: number;
  candles: import("./candles.js").Candle[];
}

export interface HealthResponse {
  ok: boolean;
  port: number;
  activeSymbols: number;
  config: {
    defaultTimeframes: string[];
    historyLimit: number;
    maxCandlesPerTimeframe: number;
  };
  cacheStatus: Record<string, Record<string, number>>;
}

export interface ApiErrorBody {
  error: true;
  message: string;
  details: Record<string, unknown>;
}
