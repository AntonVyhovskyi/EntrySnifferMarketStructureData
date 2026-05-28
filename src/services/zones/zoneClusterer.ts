import type { Candle } from "../../types/candles.js";
import type { SwingPoint, ZoneCandidate, ZoneType } from "../../types/zones.js";
import { getLatestAtr } from "../../utils/atr.js";

export interface ClusterOptions {
  atrPeriod: number;
  zoneAtrMultiplier: number;
}

function clusterSwings(
  swings: SwingPoint[],
  type: ZoneType,
  timeframe: string,
  tolerance: number
): ZoneCandidate[] {
  if (swings.length === 0) return [];

  const sorted = [...swings].sort((a, b) => a.price - b.price);
  const zones: ZoneCandidate[] = [];

  let group: SwingPoint[] = [sorted[0]];

  const flushGroup = () => {
    if (group.length === 0) return;
    const prices = group.map((s) => s.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const mid = (min + max) / 2;
    const lastTouch = group.reduce(
      (latest, s) => (s.ts > latest ? s.ts : latest),
      group[0].ts
    );

    zones.push({
      type,
      timeframe,
      min,
      max,
      mid,
      touches: group.length,
      lastTouchTs: lastTouch,
      touchTimestamps: group.map((s) => s.ts),
      touchVolumes: group.map((s) => s.volume),
      touchIndices: group.map((s) => s.index),
    });
    group = [];
  };

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (cur.price - prev.price <= tolerance) {
      group.push(cur);
    } else {
      flushGroup();
      group = [cur];
    }
  }
  flushGroup();

  return zones;
}

export function clusterZonesForTimeframe(
  candles: Candle[],
  resistanceSwings: SwingPoint[],
  supportSwings: SwingPoint[],
  timeframe: string,
  options: ClusterOptions
): ZoneCandidate[] {
  const atr = getLatestAtr(candles, options.atrPeriod);
  const tolerance = atr * options.zoneAtrMultiplier;

  const resistance = clusterSwings(
    resistanceSwings,
    "resistance",
    timeframe,
    tolerance
  );
  const support = clusterSwings(
    supportSwings,
    "support",
    timeframe,
    tolerance
  );

  return [...resistance, ...support];
}
