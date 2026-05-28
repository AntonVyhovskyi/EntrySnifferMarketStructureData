import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BackgroundSymbol } from "../../config/marketBackgroundConfig.js";
import {
  buildBackgroundSummary,
  finalizePayloadStatus,
  buildDataQuality,
} from "./analysis/backgroundScoring.js";
import type { AssetBackground } from "./types.js";

function emptyZones() {
  return {
    keySupportZones: [] as AssetBackground["marketStructure"]["keySupportZones"],
    keyResistanceZones: [] as AssetBackground["marketStructure"]["keyResistanceZones"],
  };
}

function cryptoStub(
  symbol: "BTCUSDT" | "ETHUSDT",
  trend: "bullish" | "bearish",
  changePct24h: number
): AssetBackground {
  const bearish = trend === "bearish";
  return {
    quote: {
      symbol,
      price: 100,
      changePct24h,
      changePctSession: changePct24h,
      high: 105,
      low: 95,
      volume: 1000,
      dataSource: "binance_futures",
      updatedAt: Date.now(),
      isStale: false,
    },
    dataReliability: {
      provider: "binance_futures",
      isRealData: true,
      isStale: false,
      candleCount: 400,
      lastCandleTs: Date.now(),
      warnings: [],
    },
    marketStructure: {
      trend,
      structure: bearish ? "downtrend" : "uptrend",
      lastSwingHigh: bearish ? 103 : 106,
      lastSwingLow: bearish ? 96 : 97,
      prevSwingHigh: 104,
      prevSwingLow: bearish ? 98 : 96,
      higherHighs: !bearish,
      higherLows: !bearish,
      lowerHighs: bearish,
      lowerLows: bearish,
      ...emptyZones(),
    },
    indicators: {
      ema20: bearish ? 102 : 98,
      ema50: bearish ? 104 : 96,
      ema200: bearish ? 106 : 94,
      rsi14: bearish ? 38 : 62,
      atr14: 2,
      atrPct: 2,
      adx14: bearish ? 35 : 35,
      vwap: 100,
      timeframe: "1h",
    },
    interpretation: {
      momentum: bearish ? "bearish" : "bullish",
      volatility: "normal",
      trendStrength: "strong",
      riskImpact: bearish ? "negative" : "positive",
      notes: [],
    },
    loadStatus: "ok",
  };
}

function macroMockStub(symbol: BackgroundSymbol): AssetBackground {
  return {
    quote: {
      symbol,
      price: 50,
      changePct24h: 0,
      changePctSession: 0,
      high: 52,
      low: 48,
      volume: 500,
      dataSource: "mock",
      updatedAt: Date.now(),
      isStale: false,
    },
    dataReliability: {
      provider: "mock",
      isRealData: false,
      isStale: false,
      candleCount: 400,
      lastCandleTs: Date.now(),
      warnings: [],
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
      ...emptyZones(),
    },
    indicators: {
      ema20: 50,
      ema50: 50,
      ema200: 50,
      rsi14: 50,
      atr14: 1,
      atrPct: 2,
      adx14: 15,
      vwap: 50,
      timeframe: "1h",
    },
    interpretation: {
      momentum: "neutral",
      volatility: "normal",
      trendStrength: "weak",
      riskImpact: "neutral",
      notes: [],
    },
    loadStatus: "ok",
  };
}

function failedStub(symbol: BackgroundSymbol): AssetBackground {
  return {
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
      warnings: ["failed"],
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
      ...emptyZones(),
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
      timeframe: "1h",
    },
    interpretation: {
      momentum: "neutral",
      volatility: "normal",
      trendStrength: "weak",
      riskImpact: "neutral",
      notes: [],
    },
    loadStatus: "failed",
  };
}

describe("marketBackground scoring (hardening)", () => {
  it("Case A: BTC+ETH bearish + macro mock → crypto_risk_off, crypto bearish, macro unknown, caps", () => {
    const assets: Partial<Record<BackgroundSymbol, AssetBackground>> = {
      BTCUSDT: cryptoStub("BTCUSDT", "bearish", -1.5),
      ETHUSDT: cryptoStub("ETHUSDT", "bearish", -2),
      XAUUSD: macroMockStub("XAUUSD"),
      WTI: macroMockStub("WTI"),
      EURUSD: macroMockStub("EURUSD"),
      SP500: macroMockStub("SP500"),
    };
    const dataQuality = buildDataQuality(assets, ["macro mock"]);
    assert.equal(dataQuality.macro, "mock");

    const s = buildBackgroundSummary({
      assets,
      dataQuality,
      macroProviderMode: "stooq",
    });

    assert.equal(s.cryptoBias, "bearish");
    assert.equal(s.macroBias, "unknown");
    assert.equal(s.globalBias, "crypto_risk_off");
    assert.ok(s.confidence <= 65);
    assert.ok(s.confidenceBreakdown.macroConfidence <= 20);
  });

  it("Case B: BTC+ETH bullish + macro unavailable → bullish crypto, macro unknown, global confidence capped", () => {
    const assets: Partial<Record<BackgroundSymbol, AssetBackground>> = {
      BTCUSDT: cryptoStub("BTCUSDT", "bullish", 1.2),
      ETHUSDT: cryptoStub("ETHUSDT", "bullish", 1.4),
      XAUUSD: failedStub("XAUUSD"),
      WTI: failedStub("WTI"),
      EURUSD: failedStub("EURUSD"),
      SP500: failedStub("SP500"),
    };
    const dataQuality = buildDataQuality(assets, ["all macro failed"]);
    assert.equal(dataQuality.macro, "failed");
    assert.equal(dataQuality.crypto, "ok");

    const s = buildBackgroundSummary({
      assets,
      dataQuality,
      macroProviderMode: "stooq",
    });

    assert.equal(s.cryptoBias, "bullish");
    assert.equal(s.macroBias, "unknown");
    assert.equal(s.confidenceBreakdown.macroConfidence, 0);
    assert.ok(s.confidence <= 65);
    assert.ok(s.explanation.some((l) => /mocked|unavailable/i.test(l)));
  });

  it("Case C: all providers fail → finalize status error", () => {
    const assets: Partial<Record<BackgroundSymbol, AssetBackground>> = {
      BTCUSDT: failedStub("BTCUSDT"),
      ETHUSDT: failedStub("ETHUSDT"),
      XAUUSD: failedStub("XAUUSD"),
      WTI: failedStub("WTI"),
      EURUSD: failedStub("EURUSD"),
      SP500: failedStub("SP500"),
    };
    const st = finalizePayloadStatus({
      generatedAt: 1,
      primaryTimeframe: "1h",
      dataQuality: buildDataQuality(assets, []),
      summary: null,
      assets,
      providerStatuses: { binance: "error", macro: "error" },
    });
    assert.equal(st, "error");
  });

  it("partial macro caps macroConfidence at 50", () => {
    const realSp: AssetBackground = {
      ...macroMockStub("SP500"),
      quote: { ...macroMockStub("SP500").quote, dataSource: "stooq" },
      dataReliability: {
        provider: "stooq",
        isRealData: true,
        isStale: false,
        candleCount: 400,
        lastCandleTs: Date.now(),
        warnings: [],
      },
    };
    const assets: Partial<Record<BackgroundSymbol, AssetBackground>> = {
      BTCUSDT: cryptoStub("BTCUSDT", "bullish", 1),
      ETHUSDT: cryptoStub("ETHUSDT", "bullish", 1),
      XAUUSD: failedStub("XAUUSD"),
      WTI: macroMockStub("WTI"),
      EURUSD: macroMockStub("EURUSD"),
      SP500: realSp,
    };
    const dataQuality = buildDataQuality(assets, []);
    assert.equal(dataQuality.macro, "partial");

    const s = buildBackgroundSummary({
      assets,
      dataQuality,
      macroProviderMode: "stooq",
    });
    assert.ok(s.confidenceBreakdown.macroConfidence <= 50);
  });
});
