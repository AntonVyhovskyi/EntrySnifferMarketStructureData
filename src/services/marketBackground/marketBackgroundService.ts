import { marketBackgroundConfig } from "../../config/marketBackgroundConfig.js";
import { marketConfig } from "../../config/marketConfig.js";
import {
  SUPPORTED_BACKGROUND_SYMBOLS,
  type BackgroundSymbol,
} from "../../config/marketBackgroundConfig.js";
import { isCryptoBackgroundSymbol } from "../../config/marketBackgroundConfig.js";
import {
  buildBackgroundSummary,
  buildDataQuality,
  finalizePayloadStatus,
} from "./analysis/backgroundScoring.js";
import {
  buildAssetIndicators,
  sessionChangePct,
} from "./analysis/indicators.js";
import {
  buildAssetInterpretation,
  buildAssetMarketStructure,
} from "./analysis/marketStructure.js";
import { marketBackgroundCache } from "./marketBackgroundCache.js";
import { BinanceMarketProvider } from "./providers/BinanceMarketProvider.js";
import { ExternalMacroProvider } from "./providers/ExternalMacroProvider.js";
import type { MarketProvider } from "./providers/MarketProvider.js";
import type {
  AssetBackground,
  AssetDataReliability,
  AssetTimeframeSnapshot,
  DataSourceKind,
  MarketBackgroundBody,
  MarketBackgroundGetOkResponse,
  MarketBackgroundGetResponse,
  MarketBackgroundHealthResponse,
  MarketBackgroundRefreshOkResponse,
  MarketBackgroundRefreshResponse,
  ProviderHealth,
  RefreshOptions,
} from "./types.js";

function mapQuoteSourceToReliability(
  ds: DataSourceKind
): Pick<AssetDataReliability, "provider" | "isRealData"> {
  switch (ds) {
    case "binance_futures":
      return { provider: "binance_futures", isRealData: true };
    case "stooq":
      return { provider: "stooq", isRealData: true };
    case "external":
      return { provider: "external", isRealData: true };
    case "mock":
    case "fallback":
    default:
      return { provider: "mock", isRealData: false };
  }
}

function buildOkReliability(
  dataSource: DataSourceKind,
  candles: Array<{ ts: number }>,
  isStale: boolean,
  warnings: string[]
): AssetDataReliability {
  const { provider, isRealData } = mapQuoteSourceToReliability(dataSource);
  const last = candles[candles.length - 1];
  return {
    provider,
    isRealData,
    isStale,
    candleCount: candles.length,
    lastCandleTs: last?.ts ?? 0,
    warnings,
  };
}

export class MarketBackgroundService {
  private readonly binance: BinanceMarketProvider;
  private readonly macro: ExternalMacroProvider;

  constructor() {
    this.binance = new BinanceMarketProvider(marketConfig);
    this.macro = new ExternalMacroProvider(marketBackgroundConfig);
  }

  getFromCache(): MarketBackgroundGetResponse {
    /**
     * GET /market-background — strictly in-memory reads only (no outbound HTTP/WebSocket).
     */
    const cached = marketBackgroundCache.get();
    if (!cached) {
      return {
        status: "empty_cache",
        message:
          "Market background cache is empty. Call POST /market-background/refresh first.",
      };
    }

    const cacheAgeMs = marketBackgroundCache.getAgeMs() ?? 0;
    const resp: MarketBackgroundGetOkResponse = {
      ...cached.body,
      source: "cache",
      cacheAgeMs,
    };
    return resp;
  }

  getHealth(): MarketBackgroundHealthResponse {
    const cached = marketBackgroundCache.get();
    const macroHealth =
      cached?.meta.providerStatuses.macro ?? this.resolveMacroProviderHealth();

    return {
      status: "ok",
      cache: {
        hasData: cached !== null,
        generatedAt: cached?.meta.generatedAt ?? null,
        cacheAgeMs: marketBackgroundCache.getAgeMs(),
      },
      providers: {
        binance: cached?.meta.providerStatuses.binance ?? "ok",
        macro: macroHealth,
      },
      supportedSymbols: [...SUPPORTED_BACKGROUND_SYMBOLS],
    };
  }

  async refreshMarketBackground(
    options: RefreshOptions = {}
  ): Promise<MarketBackgroundRefreshResponse> {
    const primaryTf =
      options.timeframe ?? marketBackgroundConfig.defaultTimeframe;
    const symbols =
      options.symbols ?? [...SUPPORTED_BACKGROUND_SYMBOLS];
    const timeframes = options.full
      ? marketBackgroundConfig.fullTimeframes
      : marketBackgroundConfig.timeframes;

    const warnings: string[] = [];
    const providerStatuses: Record<string, ProviderHealth> = {
      binance: "ok",
      macro: this.resolveMacroProviderHealth(),
    };

    const assets: Partial<Record<BackgroundSymbol, AssetBackground>> = {};
    let binanceFailed = false;
    let macroFailed = false;
    let macroMockUsed = false;

    for (const symbol of symbols) {
      try {
        const provider = this.providerFor(symbol);
        const asset = await this.buildAsset(
          symbol,
          provider,
          primaryTf,
          timeframes,
          options.full ?? false
        );
        assets[symbol] = asset;

        if (
          !isCryptoBackgroundSymbol(symbol) &&
          (asset.quote.dataSource === "mock" ||
            asset.quote.dataSource === "fallback")
        ) {
          macroMockUsed = true;
          warnings.push(`${symbol} loaded from mock/fallback provider`);
        }
        if (asset.quote.isStale) {
          warnings.push(`${symbol} quote/candles marked stale`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`${symbol} failed to load: ${msg}`);
        assets[symbol] = {
          quote: {
            symbol,
            price: 0,
            changePct24h: null,
            changePctSession: null,
            high: null,
            low: null,
            volume: null,
            dataSource: "fallback",
            updatedAt: Date.now(),
            isStale: true,
          },
          dataReliability: {
            provider: "mock",
            isRealData: false,
            isStale: true,
            candleCount: 0,
            lastCandleTs: 0,
            warnings: [`Load failed: ${msg}`],
          },
          marketStructure: {
            trend: "neutral",
            structure: "range",
            lastSwingHigh: null,
            lastSwingLow: null,
            prevSwingHigh: null,
            prevSwingLow: null,
            higherHighs: false,
            higherLows: false,
            lowerHighs: false,
            lowerLows: false,
            keySupportZones: [],
            keyResistanceZones: [],
          },
          indicators: {
            ema20: null,
            ema50: null,
            ema200: null,
            rsi14: null,
            atr14: null,
            atrPct: null,
            adx14: null,
            vwap: null,
            timeframe: primaryTf,
          },
          interpretation: {
            momentum: "neutral",
            volatility: "normal",
            trendStrength: "weak",
            riskImpact: "neutral",
            notes: [],
          },
          loadStatus: "failed",
          error: msg,
        };

        if (isCryptoBackgroundSymbol(symbol)) binanceFailed = true;
        else macroFailed = true;
      }
    }

    if (binanceFailed) providerStatuses.binance = "degraded";
    if (macroFailed) providerStatuses.macro = "degraded";
    if (macroMockUsed && providerStatuses.macro === "ok") {
      providerStatuses.macro = "mock";
    }

    const dataQuality = buildDataQuality(assets, warnings);
    const generatedAt = Date.now();

    const bodyWithoutStatus: Omit<MarketBackgroundBody, "status"> = {
      generatedAt,
      primaryTimeframe: primaryTf,
      dataQuality,
      summary: null,
      assets,
      providerStatuses,
    };

    const status = finalizePayloadStatus(bodyWithoutStatus);

    const summary =
      status === "error"
        ? null
        : buildBackgroundSummary({
            assets,
            dataQuality,
            macroProviderMode: marketBackgroundConfig.macroProvider,
          });

    const body: MarketBackgroundBody =
      status === "error"
        ? {
            ...bodyWithoutStatus,
            status,
            summary: null,
            message:
              "All requested assets failed to load — no actionable background summary.",
          }
        : {
            ...bodyWithoutStatus,
            status,
            summary,
          };

    marketBackgroundCache.set({
      body,
      meta: {
        generatedAt,
        providerStatuses,
        warnings,
      },
    });

    const resp: MarketBackgroundRefreshOkResponse = {
      ...body,
      source: "fresh",
      cacheAgeMs: 0,
    };

    return resp;
  }

  private providerFor(symbol: BackgroundSymbol): MarketProvider {
    return isCryptoBackgroundSymbol(symbol) ? this.binance : this.macro;
  }

  private resolveMacroProviderHealth(): ProviderHealth {
    switch (marketBackgroundConfig.macroProvider) {
      case "mock":
        return "mock";
      case "stooq":
        return "ok";
      case "external":
        return marketBackgroundConfig.macroApiBaseUrl ? "ok" : "mock";
      default:
        return "mock";
    }
  }

  private async buildAsset(
    symbol: BackgroundSymbol,
    provider: MarketProvider,
    primaryTf: string,
    timeframes: string[],
    full: boolean
  ): Promise<AssetBackground> {
    const quoteRaw = await provider.fetchQuote(symbol);
    const primaryCandles = await provider.fetchCandles(
      symbol,
      primaryTf,
      marketBackgroundConfig.historyLimit
    );

    const isStale =
      Date.now() -
        primaryCandles.candles[primaryCandles.candles.length - 1]?.ts >
      marketBackgroundConfig.staleThresholdMs;

    const relWarnings: string[] = [];
    if (primaryCandles.isMock) {
      relWarnings.push("Series flagged as mocked by provider adapter");
    }
    if (isStale) relWarnings.push("Primary series crosses stale-age threshold");

    const dataReliability = buildOkReliability(
      primaryCandles.dataSource,
      primaryCandles.candles,
      isStale,
      relWarnings
    );

    const quote = {
      symbol,
      price: quoteRaw.price,
      changePct24h: quoteRaw.changePct24h,
      changePctSession: sessionChangePct(primaryCandles.candles),
      high: quoteRaw.high,
      low: quoteRaw.low,
      volume: quoteRaw.volume,
      dataSource: primaryCandles.dataSource,
      updatedAt: quoteRaw.updatedAt,
      isStale,
    };

    const indicators = buildAssetIndicators(
      primaryCandles.candles,
      primaryTf
    );
    const marketStructure = buildAssetMarketStructure(
      primaryCandles.candles,
      indicators,
      primaryTf
    );
    const interpretation = buildAssetInterpretation(
      marketStructure,
      indicators,
      quote.changePct24h ?? quote.changePctSession,
      primaryCandles.isMock
    );

    const asset: AssetBackground = {
      quote,
      dataReliability,
      marketStructure,
      indicators,
      interpretation,
      loadStatus: "ok",
    };

    if (full) {
      const perTimeframe: Record<string, AssetTimeframeSnapshot> = {};
      const tfs = [...new Set(timeframes)];

      for (const tf of tfs) {
        if (tf === primaryTf) {
          perTimeframe[tf] = {
            timeframe: tf,
            marketStructure,
            indicators,
            interpretation,
          };
          continue;
        }

        const result = await provider.fetchCandles(
          symbol,
          tf,
          marketBackgroundConfig.historyLimit
        );
        const tfIndicators = buildAssetIndicators(result.candles, tf);
        const tfStructure = buildAssetMarketStructure(
          result.candles,
          tfIndicators,
          tf
        );
        perTimeframe[tf] = {
          timeframe: tf,
          marketStructure: tfStructure,
          indicators: tfIndicators,
          interpretation: buildAssetInterpretation(
            tfStructure,
            tfIndicators,
            sessionChangePct(result.candles),
            result.isMock
          ),
        };
      }

      asset.perTimeframe = perTimeframe;
    }

    return asset;
  }
}

export const marketBackgroundService = new MarketBackgroundService();
