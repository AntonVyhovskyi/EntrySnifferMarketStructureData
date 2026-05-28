import type { BackgroundSymbol } from "../../config/marketBackgroundConfig.js";

export type BackgroundStatus = "ok" | "partial" | "error" | "empty_cache";

/** Payload status stored in cache and returned inside successful GET/POST bodies. */
export type MarketBackgroundDataStatus = "ok" | "partial" | "error";

export type DataSourceKind =
  | "binance_futures"
  | "stooq"
  | "external"
  | "mock"
  | "fallback";

/** Provider label for client display; `fallback` maps here to `mock` with isRealData false. */
export type ReliabilityProvider =
  | "binance_futures"
  | "mock"
  | "external"
  | "stooq";

export type TrendLabel = "bullish" | "bearish" | "neutral";
export type StructureLabel =
  | "uptrend"
  | "downtrend"
  | "range"
  | "compression"
  | "expansion";
export type MomentumLabel = "bullish" | "bearish" | "neutral";
export type VolatilityLabel = "low" | "normal" | "high";
export type TrendStrengthLabel = "weak" | "medium" | "strong";
export type RiskImpactLabel = "positive" | "negative" | "neutral";

export type GlobalBias =
  | "risk_on"
  | "risk_off"
  | "mixed"
  | "neutral"
  /** Crypto-driven risk-off without reliable macro confirmation. */
  | "crypto_risk_off"
  /** Crypto looks risk-on but macro confirmation is missing (do not infer full risk-on). */
  | "crypto_risk_on";

export type CryptoBias = "bullish" | "bearish" | "neutral";
export type MacroBias =
  | "supportive"
  | "hostile"
  | "mixed"
  | "neutral"
  | "unknown";

export type BtcEthRelation =
  | "btc_leading"
  | "eth_leading"
  | "both_strong"
  | "both_weak"
  | "mixed";
export type RiskLevel = "low" | "medium" | "high";
export type ProviderHealth =
  | "ok"
  | "degraded"
  | "mock"
  | "error"
  | "unavailable";

export interface PriceZone {
  price: number;
  strength: number;
  touches: number;
  timeframe: string;
}

export interface AssetQuote {
  symbol: BackgroundSymbol;
  price: number;
  changePct24h: number | null;
  changePctSession: number | null;
  high: number | null;
  low: number | null;
  volume: number | null;
  dataSource: DataSourceKind;
  updatedAt: number;
  isStale: boolean;
}

export interface AssetDataReliability {
  provider: ReliabilityProvider;
  isRealData: boolean;
  isStale: boolean;
  candleCount: number;
  lastCandleTs: number;
  warnings: string[];
}

export interface AssetMarketStructure {
  trend: TrendLabel;
  structure: StructureLabel;
  lastSwingHigh: number | null;
  lastSwingLow: number | null;
  prevSwingHigh: number | null;
  prevSwingLow: number | null;
  higherHighs: boolean;
  higherLows: boolean;
  lowerHighs: boolean;
  lowerLows: boolean;
  keySupportZones: PriceZone[];
  keyResistanceZones: PriceZone[];
}

export interface AssetIndicators {
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  atr14: number | null;
  atrPct: number | null;
  adx14: number | null;
  vwap: number | null;
  timeframe: string;
}

export interface AssetInterpretation {
  momentum: MomentumLabel;
  volatility: VolatilityLabel;
  trendStrength: TrendStrengthLabel;
  riskImpact: RiskImpactLabel;
  notes: string[];
}

export interface AssetTimeframeSnapshot {
  timeframe: string;
  marketStructure: AssetMarketStructure;
  indicators: AssetIndicators;
  interpretation: AssetInterpretation;
}

export interface AssetBackground {
  quote: AssetQuote;
  dataReliability: AssetDataReliability;
  marketStructure: AssetMarketStructure;
  indicators: AssetIndicators;
  interpretation: AssetInterpretation;
  perTimeframe?: Record<string, AssetTimeframeSnapshot>;
  loadStatus: "ok" | "failed";
  error?: string;
}

export interface DataQuality {
  crypto: "ok" | "partial" | "failed";
  macro: "ok" | "partial" | "mock" | "failed";
  warnings: string[];
}

export interface ConfidenceBreakdown {
  cryptoConfidence: number;
  macroConfidence: number;
  structureConfidence: number;
  /** 0 = no penalty; higher = stronger penalty applied to blending. */
  dataQualityPenalty: number;
}

export interface BackgroundSummary {
  globalBias: GlobalBias;
  cryptoBias: CryptoBias;
  macroBias: MacroBias;
  btcEthRelation: BtcEthRelation;
  riskLevel: RiskLevel;
  /** Blended global confidence (0–100), already capped per macro/mock rules. */
  confidence: number;
  confidenceBreakdown: ConfidenceBreakdown;
  explanation: string[];
  altcoinScenarioSupport: {
    long: "favorable" | "neutral" | "unfavorable";
    short: "favorable" | "neutral" | "unfavorable";
    notes: string[];
  };
}

/** Flat payload stored in cache and returned from GET/POST (no nested duplicate status). */
export interface MarketBackgroundBody {
  status: MarketBackgroundDataStatus;
  generatedAt: number;
  primaryTimeframe: string;
  dataQuality: DataQuality;
  summary: BackgroundSummary | null;
  assets: Partial<Record<BackgroundSymbol, AssetBackground>>;
  providerStatuses: Record<string, ProviderHealth>;
  /** Present when status is error and no trustworthy summary could be formed. */
  message?: string;
}

export interface CacheMeta {
  generatedAt: number;
  providerStatuses: Record<string, ProviderHealth>;
  warnings: string[];
}

export interface CachedMarketBackground {
  body: MarketBackgroundBody;
  meta: CacheMeta;
}

export interface RefreshOptions {
  symbols?: BackgroundSymbol[];
  timeframe?: string;
  full?: boolean;
}

/** Successful GET /market-background (cached data). */
export interface MarketBackgroundGetOkResponse extends MarketBackgroundBody {
  source: "cache";
  cacheAgeMs: number;
}

export type MarketBackgroundGetResponse =
  | MarketBackgroundGetOkResponse
  | {
      status: "empty_cache";
      message: string;
    };

export interface MarketBackgroundRefreshOkResponse extends MarketBackgroundBody {
  source: "fresh";
  cacheAgeMs: number;
}

export type MarketBackgroundRefreshResponse = MarketBackgroundRefreshOkResponse;

export interface MarketBackgroundHealthResponse {
  status: "ok";
  cache: {
    hasData: boolean;
    generatedAt: number | null;
    cacheAgeMs: number | null;
  };
  providers: {
    binance: ProviderHealth;
    macro: ProviderHealth;
  };
  supportedSymbols: BackgroundSymbol[];
}
