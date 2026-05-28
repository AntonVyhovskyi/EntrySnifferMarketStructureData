import {
  filterClosedCandles,
  sanitizeCandles,
  type Candle,
  type TimeframeCandles,
} from "../../types/candles.js";
import type {
  CachedZonesResponse,
  DetectZonesResponse,
  ScoredZone,
  ZoneCandidate,
  ZoneOptions,
} from "../../types/zones.js";
import { detectSwings } from "./swingDetector.js";
import { clusterZonesForTimeframe } from "./zoneClusterer.js";
import { scoreZone, zoneWidthInAtr } from "./zoneScorer.js";

export const MIN_CANDLES_FOR_ZONES = 50;
export const DEFAULT_MAX_ZONES = 20;

export interface ValidationError {
  message: string;
}

export function validateDetectRequest(body: unknown): ValidationError | null {
  if (!body || typeof body !== "object") {
    return { message: "Request body must be a JSON object" };
  }

  const req = body as Record<string, unknown>;

  if (typeof req.symbol !== "string" || req.symbol.trim() === "") {
    return { message: "symbol is required and must be a non-empty string" };
  }

  if (!req.timeframes || typeof req.timeframes !== "object") {
    return { message: "timeframes is required and must be an object" };
  }

  const timeframes = req.timeframes as Record<string, unknown>;
  const keys = Object.keys(timeframes);

  if (keys.length === 0) {
    return { message: "At least one timeframe must be provided" };
  }

  for (const tf of keys) {
    const candles = timeframes[tf];
    if (!Array.isArray(candles)) {
      return { message: `timeframes.${tf} must be an array of candles` };
    }
    const err = validateCandleArray(tf, candles);
    if (err) return err;
  }

  if (req.options !== undefined && typeof req.options !== "object") {
    return { message: "options must be an object when provided" };
  }

  return null;
}

function validateCandleArray(
  label: string,
  candles: unknown[]
): ValidationError | null {
  if (candles.length < MIN_CANDLES_FOR_ZONES) {
    return {
      message: `${label} must contain at least ${MIN_CANDLES_FOR_ZONES} candles (got ${candles.length})`,
    };
  }

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i] as Record<string, unknown>;
    const fields = ["ts", "open", "high", "low", "close", "volume"] as const;
    for (const field of fields) {
      const val = c?.[field];
      if (typeof val !== "number" || !Number.isFinite(val)) {
        return {
          message: `${label}[${i}].${field} must be a valid number`,
        };
      }
    }
    if ((c.high as number) < (c.low as number)) {
      return { message: `${label}[${i}]: high must be >= low` };
    }
  }

  return null;
}

function filterZones(
  candidates: ZoneCandidate[],
  candlesByTf: Record<string, Candle[]>,
  options: ZoneOptions,
  currentPrice: number
): ZoneCandidate[] {
  return candidates.filter((zone) => {
    if (zone.touches < options.minTouches) return false;

    const distancePct =
      (Math.abs(zone.mid - currentPrice) / currentPrice) * 100;
    if (distancePct > options.maxDistancePct) return false;

    const candles = candlesByTf[zone.timeframe];
    const widthAtr = zoneWidthInAtr(zone, candles, options.atrPeriod);
    if (widthAtr > options.maxZoneWidthAtr) return false;

    return true;
  });
}

export function detectMultiTimeframeZones(
  symbol: string,
  rawTimeframes: TimeframeCandles,
  options: ZoneOptions,
  currentPriceOverride?: number,
  maxZones: number = DEFAULT_MAX_ZONES
): DetectZonesResponse {
  const timeframes: TimeframeCandles = {};
  for (const [tf, raw] of Object.entries(rawTimeframes)) {
    timeframes[tf] = sanitizeCandles(
      raw.map((c) => ({ ...c, isClosed: c.isClosed ?? true }))
    );
  }

  const currentPrice =
    currentPriceOverride ?? resolveCurrentPriceFromSeries(timeframes);

  const zones = runDetection(symbol, timeframes, options, currentPrice, maxZones);
  return { symbol, currentPrice, zones };
}

export function detectZonesFromCache(
  symbol: string,
  closedByTimeframe: TimeframeCandles,
  options: ZoneOptions,
  currentPrice: number,
  timeframesUsed: string[],
  maxZones: number = DEFAULT_MAX_ZONES
): CachedZonesResponse {
  const timeframes: TimeframeCandles = {};
  for (const [tf, raw] of Object.entries(closedByTimeframe)) {
    timeframes[tf] = sanitizeCandles(raw);
  }

  const zones = runDetection(symbol, timeframes, options, currentPrice, maxZones);

  return {
    symbol,
    currentPrice,
    zones,
    source: "cache",
    timeframesUsed,
  };
}

function resolveCurrentPriceFromSeries(
  timeframes: TimeframeCandles
): number {
  const priority = ["1m", "5m", "15m", "1h", "4h", "1d"];
  for (const tf of priority) {
    const series = timeframes[tf];
    if (series?.length) return series[series.length - 1].close;
  }
  const firstKey = Object.keys(timeframes)[0];
  const candles = timeframes[firstKey];
  return candles[candles.length - 1].close;
}

function runDetection(
  _symbol: string,
  timeframes: TimeframeCandles,
  options: ZoneOptions,
  currentPrice: number,
  maxZones: number
): ScoredZone[] {
  const allCandidates: ZoneCandidate[] = [];

  for (const [timeframe, candles] of Object.entries(timeframes)) {
    if (candles.length < MIN_CANDLES_FOR_ZONES) continue;

    const closed = filterClosedCandles(candles);
    if (closed.length < MIN_CANDLES_FOR_ZONES) continue;

    const { highs, lows } = detectSwings(closed, {
      swingLeft: options.swingLeft,
      swingRight: options.swingRight,
    });

    const zones = clusterZonesForTimeframe(
      closed,
      highs,
      lows,
      timeframe,
      {
        atrPeriod: options.atrPeriod,
        zoneAtrMultiplier: options.zoneAtrMultiplier,
      }
    );

    allCandidates.push(...zones);
  }

  const filtered = filterZones(
    allCandidates,
    timeframes,
    options,
    currentPrice
  );

  return filtered
    .map((zone) =>
      scoreZone(zone, {
        candles: timeframes[zone.timeframe],
        atrPeriod: options.atrPeriod,
        currentPrice,
        maxDistancePct: options.maxDistancePct,
      })
    )
    .sort((a, b) => b.strength - a.strength)
    .slice(0, maxZones);
}
