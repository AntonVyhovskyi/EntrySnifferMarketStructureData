import type { Candle } from "../../types/candles.js";
import type { ZoneCandidate, ScoredZone } from "../../types/zones.js";
import { calculateAtr } from "../../utils/atr.js";
import {
  clamp01,
  getTimeframeWeight,
  round,
} from "../../utils/normalize.js";

export interface ScoreContext {
  candles: Candle[];
  atrPeriod: number;
  currentPrice: number;
  maxDistancePct: number;
}

function averageVolume(candles: Candle[]): number {
  if (candles.length === 0) return 1;
  const sum = candles.reduce((acc, c) => acc + c.volume, 0);
  return sum / candles.length || 1;
}

function computeVolumeScore(
  zone: ZoneCandidate,
  candles: Candle[]
): number {
  const avgVol = averageVolume(candles);
  if (zone.touchVolumes.length === 0) return 0;

  const ratios = zone.touchVolumes.map((v) => v / avgVol);
  const meanRatio =
    ratios.reduce((a, b) => a + b, 0) / ratios.length;
  return clamp01(meanRatio / 2);
}

function computeFreshnessScore(
  zone: ZoneCandidate,
  candles: Candle[]
): number {
  if (candles.length === 0) return 0;
  const firstTs = candles[0].ts;
  const lastTs = candles[candles.length - 1].ts;
  const span = Math.max(lastTs - firstTs, 1);
  const age = lastTs - zone.lastTouchTs;
  return clamp01(1 - age / span);
}

function computeTouchScore(touches: number): number {
  return clamp01((touches - 1) / 6);
}

function computeDistancePct(mid: number, currentPrice: number): number {
  if (currentPrice <= 0) return 100;
  return (Math.abs(mid - currentPrice) / currentPrice) * 100;
}

function buildZoneId(zone: ZoneCandidate): string {
  const minKey = Math.round(zone.min * 100);
  const maxKey = Math.round(zone.max * 100);
  return `${zone.type}_${zone.timeframe}_${minKey}_${maxKey}`;
}

function buildReason(
  zone: ZoneCandidate,
  distancePct: number,
  volumeScore: number,
  freshnessScore: number
): string {
  const parts: string[] = [];
  parts.push(`${zone.touches} touch${zone.touches === 1 ? "" : "es"}`);

  if (freshnessScore >= 0.6) {
    parts.push("recent reaction");
  } else if (freshnessScore >= 0.35) {
    parts.push("moderately recent touch");
  }

  if (volumeScore >= 0.6) {
    parts.push("high relative volume");
  } else if (volumeScore >= 0.35) {
    parts.push("above-average volume at touches");
  }

  parts.push(`${zone.timeframe} timeframe`);

  if (distancePct <= 2) {
    parts.push("very close to current price");
  } else if (distancePct <= 5) {
    parts.push("close to current price");
  }

  return parts.join(", ");
}

export function scoreZone(
  zone: ZoneCandidate,
  context: ScoreContext
): ScoredZone {
  const { candles, currentPrice } = context;

  const volumeScore = computeVolumeScore(zone, candles);
  const freshnessScore = computeFreshnessScore(zone, candles);
  const touchScore = computeTouchScore(zone.touches);
  const distancePct = computeDistancePct(zone.mid, currentPrice);

  const distanceScore = clamp01(1 - distancePct / context.maxDistancePct);
  const tfWeight = getTimeframeWeight(zone.timeframe);

  const rawStrength =
    (touchScore * 0.35 +
      freshnessScore * 0.25 +
      distanceScore * 0.2 +
      volumeScore * 0.2) *
    tfWeight;

  const strength = clamp01(rawStrength);

  return {
    id: buildZoneId(zone),
    type: zone.type,
    timeframe: zone.timeframe,
    min: round(zone.min, 6),
    max: round(zone.max, 6),
    mid: round(zone.mid, 6),
    touches: zone.touches,
    lastTouchTs: zone.lastTouchTs,
    strength: round(strength, 4),
    distancePct: round(distancePct, 4),
    volumeScore: round(volumeScore, 4),
    freshnessScore: round(freshnessScore, 4),
    touchScore: round(touchScore, 4),
    reason: buildReason(zone, distancePct, volumeScore, freshnessScore),
  };
}

export function zoneWidthInAtr(
  zone: ZoneCandidate,
  candles: Candle[],
  atrPeriod: number
): number {
  const atrSeries = calculateAtr(candles, atrPeriod);
  const lastAtr =
    atrSeries.filter(Number.isFinite).pop() ??
    Math.max(zone.max - zone.min, 0.0001);
  const width = zone.max - zone.min;
  return width / lastAtr;
}
