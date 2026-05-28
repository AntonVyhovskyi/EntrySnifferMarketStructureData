import { marketConfig } from "../../config/marketConfig.js";
import type { Candle } from "../../types/candles.js";
import { getLatestAtr } from "../../utils/atr.js";
import { latestEma, latestRsi } from "../../utils/indicators.js";
import { round } from "../../utils/normalize.js";
import { detectSwings } from "../zones/swingDetector.js";
import { buildMarketStructure } from "../marketStructure/marketStructureBuilder.js";
import {
  buildCacheKey,
  marketStructureCache,
} from "../marketStructure/marketStructureCache.js";
import type {
  Diagnostics,
  MarketStructure,
  MarketStructureResult,
} from "../marketStructure/types.js";

export type TrendDirection = "bullish" | "bearish" | "sideways" | "unknown";

export interface EmaInfo {
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  alignment: TrendDirection;
}

export interface TimeframeMetrics {
  trend: TrendDirection;
  atr: { value: number | null; pct: number | null };
  rsi: number | null;
  ema: EmaInfo;
  /** Legacy shallow structure: "HH-HL" / "LH-LL" / mixed. Retained for backward compat. */
  structure: string | null;
  /** Production-grade structure with BOS / CHOCH / range / quality / risk. */
  marketStructure: MarketStructure | null;
  lastClose: number;
  changePct: number | null;
}

export interface DayRange {
  high: number | null;
  low: number | null;
  positionPct: number | null;
}

export interface MarketSnapshot {
  symbol: string;
  currentPrice: number;
  generatedAt: number;
  perTimeframe: Record<string, TimeframeMetrics>;
  dayRange: DayRange;
}

function buildEmaInfo(candles: Candle[]): EmaInfo {
  const ema20 = latestEma(candles, 20);
  const ema50 = latestEma(candles, 50);
  const ema200 = latestEma(candles, 200);

  let alignment: TrendDirection = "unknown";
  if (ema20 !== null && ema50 !== null) {
    if (ema200 !== null) {
      if (ema20 > ema50 && ema50 > ema200) alignment = "bullish";
      else if (ema20 < ema50 && ema50 < ema200) alignment = "bearish";
      else alignment = "sideways";
    } else if (ema20 > ema50) {
      alignment = "bullish";
    } else if (ema20 < ema50) {
      alignment = "bearish";
    } else {
      alignment = "sideways";
    }
  }

  return {
    ema20: ema20 !== null ? round(ema20, 4) : null,
    ema50: ema50 !== null ? round(ema50, 4) : null,
    ema200: ema200 !== null ? round(ema200, 4) : null,
    alignment,
  };
}

/**
 * Reads market structure from last two confirmed swing highs and lows.
 * Returns short labels: HH-HL (uptrend), LH-LL (downtrend), or mixed.
 */
function detectStructure(candles: Candle[]): string | null {
  const closed = candles.filter((c) => c.isClosed);
  if (closed.length < 30) return null;

  const { highs, lows } = detectSwings(closed, { swingLeft: 3, swingRight: 3 });
  if (highs.length < 2 || lows.length < 2) return null;

  const lastHigh = highs[highs.length - 1];
  const prevHigh = highs[highs.length - 2];
  const lastLow = lows[lows.length - 1];
  const prevLow = lows[lows.length - 2];

  const highLabel = lastHigh.price > prevHigh.price ? "HH" : "LH";
  const lowLabel = lastLow.price > prevLow.price ? "HL" : "LL";

  return `${highLabel}-${lowLabel}`;
}

function dayRangeFromCandles(
  candles: Candle[],
  currentPrice: number
): DayRange {
  if (candles.length === 0) {
    return { high: null, low: null, positionPct: null };
  }
  const last = candles[candles.length - 1];
  const cutoff = last.ts - 24 * 60 * 60 * 1000;
  const recent = candles.filter((c) => c.ts >= cutoff);
  if (recent.length === 0) {
    return { high: null, low: null, positionPct: null };
  }

  const high = Math.max(...recent.map((c) => c.high));
  const low = Math.min(...recent.map((c) => c.low));
  const range = high - low;
  const positionPct = range > 0 ? ((currentPrice - low) / range) * 100 : 50;

  return {
    high: round(high, 4),
    low: round(low, 4),
    positionPct: round(positionPct, 2),
  };
}

/**
 * Cached market-structure computation.
 * Cache key: `${symbol}:${tf}:${lastClosedTs}` (TTL controlled by config).
 * When a new candle closes, the key automatically changes — no manual flush.
 */
export function buildMarketStructureCached(
  symbol: string,
  timeframe: string,
  candles: Candle[],
  opts: {
    ema20?: number | null;
    ema50?: number | null;
    ema200?: number | null;
    rsi?: number | null;
    atr?: number | null;
    htfAgreement?: number;
    nearestSupportPrice?: number;
    nearestResistancePrice?: number;
  }
): MarketStructureResult {
  const lastClosed = [...candles].reverse().find((c) => c.isClosed);
  const lastClosedTs = lastClosed?.ts ?? null;
  const key = buildCacheKey(symbol, timeframe, lastClosedTs);

  const cached = marketStructureCache.get(key);
  if (cached) {
    return {
      marketStructure: cached.marketStructure,
      diagnostics: { ...cached.diagnostics, cacheHit: true },
    };
  }

  const result = buildMarketStructure({
    candles,
    ema20: opts.ema20 ?? null,
    ema50: opts.ema50 ?? null,
    ema200: opts.ema200 ?? null,
    rsi: opts.rsi ?? null,
    atr: opts.atr ?? null,
    htfAgreement: opts.htfAgreement,
    nearestSupportPrice: opts.nearestSupportPrice,
    nearestResistancePrice: opts.nearestResistancePrice,
  });
  marketStructureCache.set(key, result);
  return {
    marketStructure: result.marketStructure,
    diagnostics: { ...result.diagnostics, cacheHit: false },
  };
}

export interface BuildTimeframeMetricsOptions {
  symbol?: string;
  timeframe?: string;
  htfAgreement?: number;
}

function buildTimeframeMetrics(
  candles: Candle[],
  opts: BuildTimeframeMetricsOptions = {}
): { metrics: TimeframeMetrics; diagnostics: Diagnostics | null } | null {
  if (candles.length < 20) return null;

  const ema = buildEmaInfo(candles);
  const atrValue = candles.length >= 15 ? getLatestAtr(candles, 14) : null;
  const lastClose = candles[candles.length - 1].close;
  const prevClose = candles.length >= 2 ? candles[candles.length - 2].close : null;
  const atrPct =
    atrValue !== null && lastClose > 0 ? (atrValue / lastClose) * 100 : null;
  const rsi = latestRsi(candles, 14);
  const structure = detectStructure(candles);
  const changePct =
    prevClose !== null && prevClose > 0
      ? ((lastClose - prevClose) / prevClose) * 100
      : null;

  let marketStructure: MarketStructure | null = null;
  let diagnostics: Diagnostics | null = null;

  if (marketConfig.marketStructureEnabled) {
    const built =
      opts.symbol && opts.timeframe
        ? buildMarketStructureCached(opts.symbol, opts.timeframe, candles, {
            ema20: ema.ema20,
            ema50: ema.ema50,
            ema200: ema.ema200,
            rsi,
            atr: atrValue,
            htfAgreement: opts.htfAgreement,
          })
        : buildMarketStructure({
            candles,
            ema20: ema.ema20,
            ema50: ema.ema50,
            ema200: ema.ema200,
            rsi,
            atr: atrValue,
            htfAgreement: opts.htfAgreement,
          });

    if (built.marketStructure.summary !== "Insufficient data") {
      marketStructure = built.marketStructure;
    }
    diagnostics = built.diagnostics;
  }

  return {
    metrics: {
      trend: ema.alignment,
      atr: {
        value: atrValue !== null ? round(atrValue, 4) : null,
        pct: atrPct !== null ? round(atrPct, 4) : null,
      },
      rsi: rsi !== null ? round(rsi, 2) : null,
      ema,
      structure,
      marketStructure,
      lastClose: round(lastClose, 6),
      changePct: changePct !== null ? round(changePct, 4) : null,
    },
    diagnostics,
  };
}

/**
 * HTF agreement input for a lower timeframe based on already-computed
 * structures of higher timeframes. Returns 0..1 — 1 if all HTFs share the
 * same bullish/bearish direction, scaled down on conflict.
 */
function deriveHtfAgreement(
  tf: string,
  computed: Record<string, TimeframeMetrics>
): number {
  const order = ["1m", "3m", "5m", "15m", "30m", "1h", "4h", "1d"];
  const ownIdx = order.indexOf(tf);
  if (ownIdx < 0) return 0.5;
  const htfs = order.slice(ownIdx + 1);
  const dirs = htfs
    .map((t) => computed[t]?.marketStructure?.direction)
    .filter((d): d is NonNullable<typeof d> => !!d);
  if (dirs.length === 0) return 0.5;
  const bullish = dirs.filter((d) => d === "bullish").length;
  const bearish = dirs.filter((d) => d === "bearish").length;
  const dominant = Math.max(bullish, bearish);
  return dominant / dirs.length;
}

export function buildMarketSnapshot(
  symbol: string,
  candlesByTimeframe: Record<string, Candle[]>,
  currentPrice: number
): MarketSnapshot {
  const perTimeframe: Record<string, TimeframeMetrics> = {};

  // Compute from highest to lowest so each lower TF can read HTF agreement.
  const order = ["1d", "4h", "1h", "30m", "15m", "5m", "3m", "1m"];
  const sortedTfs = Object.keys(candlesByTimeframe).sort(
    (a, b) => order.indexOf(a) - order.indexOf(b)
  );

  for (const tf of sortedTfs) {
    const htfAgreement = deriveHtfAgreement(tf, perTimeframe);
    const built = buildTimeframeMetrics(candlesByTimeframe[tf], {
      symbol,
      timeframe: tf,
      htfAgreement,
    });
    if (built) perTimeframe[tf] = built.metrics;
  }

  const dayRangeSource =
    candlesByTimeframe["1m"] ??
    candlesByTimeframe["5m"] ??
    candlesByTimeframe["15m"] ??
    candlesByTimeframe["1h"];

  const dayRange = dayRangeSource
    ? dayRangeFromCandles(dayRangeSource, currentPrice)
    : { high: null, low: null, positionPct: null };

  return {
    symbol,
    currentPrice: round(currentPrice, 6),
    generatedAt: Date.now(),
    perTimeframe,
    dayRange,
  };
}
