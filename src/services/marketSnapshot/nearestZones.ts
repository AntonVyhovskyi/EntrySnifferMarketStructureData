import type { ScoredZone, ZoneType } from "../../types/zones.js";
import { round } from "../../utils/normalize.js";

export interface NearestZone {
  id: string;
  type: ZoneType;
  timeframe: string;
  mid: number;
  min: number;
  max: number;
  distancePct: number;
  distanceAtr: number | null;
  strength: number;
  touches: number;
}

export interface NearestZones {
  support: NearestZone[];
  resistance: NearestZone[];
}

function toNearest(
  z: ScoredZone,
  currentPrice: number,
  atrRef: number | null
): NearestZone {
  const distance = Math.abs(z.mid - currentPrice);
  return {
    id: z.id,
    type: z.type,
    timeframe: z.timeframe,
    mid: z.mid,
    min: z.min,
    max: z.max,
    distancePct: z.distancePct,
    distanceAtr:
      atrRef && atrRef > 0 ? round(distance / atrRef, 3) : null,
    strength: z.strength,
    touches: z.touches,
  };
}

export function extractNearestZones(
  zones: ScoredZone[],
  currentPrice: number,
  atrReference: number | null,
  topN: number = 3
): NearestZones {
  const support = zones
    .filter((z) => z.type === "support" && z.mid < currentPrice)
    .sort(
      (a, b) =>
        Math.abs(a.mid - currentPrice) - Math.abs(b.mid - currentPrice)
    )
    .slice(0, topN)
    .map((z) => toNearest(z, currentPrice, atrReference));

  const resistance = zones
    .filter((z) => z.type === "resistance" && z.mid > currentPrice)
    .sort(
      (a, b) =>
        Math.abs(a.mid - currentPrice) - Math.abs(b.mid - currentPrice)
    )
    .slice(0, topN)
    .map((z) => toNearest(z, currentPrice, atrReference));

  return { support, resistance };
}
