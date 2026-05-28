export type MacroProviderMode = "mock" | "stooq" | "external";

export interface MarketBackgroundConfig {
  /** Primary timeframe for per-asset structure / indicators when not overridden. */
  defaultTimeframe: string;
  timeframes: string[];
  /** Extra timeframe when `full=true` refresh. */
  fullTimeframes: string[];
  historyLimit: number;
  /** Candle series older than this is marked stale on quotes. */
  staleThresholdMs: number;
  macroProvider: MacroProviderMode;
  /** Optional API key for future Polygon / TwelveData integrations. */
  macroApiKey: string | null;
  macroApiBaseUrl: string | null;
  /** Optional Stooq CSV API key (https://stooq.com/q/d/?s=eurusd&get_apikey). */
  stooqApiKey: string | null;
}

function envMode(name: string, def: MacroProviderMode): MacroProviderMode {
  const raw = (process.env[name] ?? def).toLowerCase();
  if (raw === "stooq" || raw === "external" || raw === "mock") return raw;
  return def;
}

export const marketBackgroundConfig: MarketBackgroundConfig = {
  defaultTimeframe: process.env.MARKET_BACKGROUND_TF ?? "1h",
  timeframes: ["5m", "15m", "1h", "4h"],
  fullTimeframes: ["5m", "15m", "1h", "4h", "1d"],
  historyLimit: Number(process.env.MARKET_BACKGROUND_HISTORY_LIMIT) || 500,
  staleThresholdMs:
    Number(process.env.MARKET_BACKGROUND_STALE_MS) || 6 * 60 * 60 * 1000,
  macroProvider: envMode("MACRO_PROVIDER", "stooq"),
  macroApiKey: process.env.MACRO_API_KEY ?? null,
  macroApiBaseUrl: process.env.MACRO_API_BASE_URL ?? null,
  stooqApiKey: process.env.STOOQ_API_KEY ?? null,
};

export const SUPPORTED_BACKGROUND_SYMBOLS = [
  "BTCUSDT",
  "ETHUSDT",
  "XAUUSD",
  "WTI",
  "EURUSD",
  "SP500",
] as const;

export type BackgroundSymbol = (typeof SUPPORTED_BACKGROUND_SYMBOLS)[number];

export const CRYPTO_BACKGROUND_SYMBOLS = ["BTCUSDT", "ETHUSDT"] as const;

export const MACRO_BACKGROUND_SYMBOLS = [
  "XAUUSD",
  "WTI",
  "EURUSD",
  "SP500",
] as const;

export function isBackgroundSymbol(s: string): s is BackgroundSymbol {
  return (SUPPORTED_BACKGROUND_SYMBOLS as readonly string[]).includes(s);
}

export function isCryptoBackgroundSymbol(s: string): boolean {
  return (CRYPTO_BACKGROUND_SYMBOLS as readonly string[]).includes(s);
}
