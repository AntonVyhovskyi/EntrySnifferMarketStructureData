import type { ScoredZone, ZoneType } from "../../types/zones.js";
import { round } from "../../utils/normalize.js";

export interface LevelEntry {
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
  lastTouchTs: number;
  reason: string;
}

export interface LevelsSummary {
  totalSupport: number;
  totalResistance: number;
  nearestSupport: LevelEntry | null;
  nearestResistance: LevelEntry | null;
  strongestSupport: LevelEntry | null;
  strongestResistance: LevelEntry | null;
}

export interface LevelsResult {
  symbol: string;
  currentPrice: number;
  atrReference: number | null;
  support: LevelEntry[];
  resistance: LevelEntry[];
  summary: LevelsSummary;
}

function toEntry(
  z: ScoredZone,
  currentPrice: number,
  atrReference: number | null
): LevelEntry {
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
      atrReference && atrReference > 0
        ? round(distance / atrReference, 3)
        : null,
    strength: z.strength,
    touches: z.touches,
    lastTouchTs: z.lastTouchTs,
    reason: z.reason,
  };
}

function strongest(list: LevelEntry[]): LevelEntry | null {
  if (list.length === 0) return null;
  return [...list].sort((a, b) => b.strength - a.strength)[0];
}

/**
 * Builds a structured S/R view.
 * `support` is sorted from closest-below-price down to far-below.
 * `resistance` is sorted from closest-above-price up to far-above.
 * Each list also exposes the strongest entry via summary.
 */
export function buildLevels(
  symbol: string,
  zones: ScoredZone[],
  currentPrice: number,
  atrReference: number | null,
  minStrength: number = 0
): LevelsResult {
  const filtered = zones.filter((z) => z.strength >= minStrength);

  const support = filtered
    .filter((z) => z.type === "support" && z.mid < currentPrice)
    .map((z) => toEntry(z, currentPrice, atrReference))
    .sort((a, b) => b.mid - a.mid);

  const resistance = filtered
    .filter((z) => z.type === "resistance" && z.mid > currentPrice)
    .map((z) => toEntry(z, currentPrice, atrReference))
    .sort((a, b) => a.mid - b.mid);

  return {
    symbol,
    currentPrice,
    atrReference,
    support,
    resistance,
    summary: {
      totalSupport: support.length,
      totalResistance: resistance.length,
      nearestSupport: support[0] ?? null,
      nearestResistance: resistance[0] ?? null,
      strongestSupport: strongest(support),
      strongestResistance: strongest(resistance),
    },
  };
}
