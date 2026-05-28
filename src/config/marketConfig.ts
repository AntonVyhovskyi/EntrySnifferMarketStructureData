export interface MarketConfig {
  port: number;
  binanceFuturesRestBaseUrl: string;
  binanceFuturesWsBaseUrl: string;
  defaultTimeframes: string[];
  historyLimit: number;
  maxCandlesPerTimeframe: number;
  maxActiveSymbols: number;
  startupSymbols: string[];
  marketStructureEnabled: boolean;
  marketStructureCacheTtlMs: number;
}

function boolEnv(name: string, def: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return def;
  return /^(1|true|yes|on)$/i.test(raw.trim());
}

export const marketConfig: MarketConfig = {
  port: Number(process.env.PORT) || 8081,
  binanceFuturesRestBaseUrl:
    process.env.BINANCE_FUTURES_REST_URL ?? "https://fapi.binance.com",
  binanceFuturesWsBaseUrl:
    process.env.BINANCE_FUTURES_WS_URL ?? "wss://fstream.binance.com/ws",
  defaultTimeframes: ["1m", "5m", "15m", "1h"],
  historyLimit: 1000,
  maxCandlesPerTimeframe: 2000,
  maxActiveSymbols: 20,
  startupSymbols: [],
  marketStructureEnabled: boolEnv("MARKET_STRUCTURE_ENABLED", true),
  marketStructureCacheTtlMs:
    Number(process.env.MARKET_STRUCTURE_CACHE_TTL_MS) || 5000,
};
