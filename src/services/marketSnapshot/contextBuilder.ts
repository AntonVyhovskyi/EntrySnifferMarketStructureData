import type { Candle, TimeframeCandles } from "../../types/candles.js";
import { filterClosedCandles } from "../../types/candles.js";
import type { MarketDataManager } from "../marketData/marketDataManager.js";
import { getLatestAtr } from "../../utils/atr.js";
import { mergeOptions, round } from "../../utils/normalize.js";
import {
  detectZonesFromCache,
  MIN_CANDLES_FOR_ZONES,
} from "../zones/multiTimeframeZones.js";
import {
  extractNearestZones,
  type NearestZones,
} from "./nearestZones.js";
import {
  buildLevels,
  type LevelsResult,
} from "./levelsBuilder.js";
import {
  buildMarketSnapshot,
  type MarketSnapshot,
} from "./snapshotBuilder.js";

export interface MarketContext {
  symbol: string;
  currentPrice: number;
  generatedAt: number;
  snapshot: MarketSnapshot;
  levels: LevelsResult;
  nearest: NearestZones;
  recentCandles: Record<string, Candle[]>;
}

export interface BuildContextOptions {
  recentCandlesTimeframe?: string;
  recentCandlesCount?: number;
  maxDistancePct?: number;
  minStrength?: number;
  maxZones?: number;
}

interface HttpError extends Error {
  statusCode?: number;
}

function httpError(message: string, statusCode: number): HttpError {
  const err = new Error(message) as HttpError;
  err.statusCode = statusCode;
  return err;
}

export function buildMarketContext(
  symbol: string,
  manager: MarketDataManager,
  opts: BuildContextOptions = {}
): MarketContext {
  const info = manager.getSymbol(symbol);
  if (!info) {
    throw httpError(`Symbol ${symbol} is not monitored`, 404);
  }

  const currentPrice = manager.getCurrentPrice(symbol);
  if (currentPrice === null) {
    throw httpError(`No price available for ${symbol}`, 404);
  }

  const candlesByTf: Record<string, Candle[]> = {};
  for (const tf of info.timeframes) {
    candlesByTf[tf] = manager.getCandles(symbol, tf);
  }

  const snapshot = buildMarketSnapshot(symbol, candlesByTf, currentPrice);

  const closedByTf: TimeframeCandles = {};
  for (const tf of Object.keys(candlesByTf)) {
    const closed = filterClosedCandles(candlesByTf[tf]);
    if (closed.length >= MIN_CANDLES_FOR_ZONES) closedByTf[tf] = closed;
  }

  const maxDistancePct = opts.maxDistancePct ?? 15;
  const minStrength = opts.minStrength ?? 0;
  const maxZones = opts.maxZones ?? 50;

  let zones: import("../../types/zones.js").ScoredZone[] = [];
  if (Object.keys(closedByTf).length > 0) {
    const detection = detectZonesFromCache(
      symbol,
      closedByTf,
      mergeOptions({ maxDistancePct }),
      currentPrice,
      Object.keys(closedByTf),
      maxZones
    );
    zones = detection.zones;
  }

  const atrReference =
    candlesByTf["1h"] && candlesByTf["1h"].length >= 15
      ? round(getLatestAtr(candlesByTf["1h"], 14), 4)
      : candlesByTf["15m"] && candlesByTf["15m"].length >= 15
        ? round(getLatestAtr(candlesByTf["15m"], 14), 4)
        : null;

  const levels = buildLevels(
    symbol,
    zones,
    currentPrice,
    atrReference,
    minStrength
  );

  const nearest = extractNearestZones(zones, currentPrice, atrReference, 3);

  const recentTf = opts.recentCandlesTimeframe ?? "15m";
  const recentCount = opts.recentCandlesCount ?? 20;
  const recentCandles: Record<string, Candle[]> = {};
  const series = candlesByTf[recentTf];
  if (series?.length) {
    recentCandles[recentTf] = series.slice(-recentCount);
  }

  return {
    symbol,
    currentPrice,
    generatedAt: Date.now(),
    snapshot,
    levels,
    nearest,
    recentCandles,
  };
}
