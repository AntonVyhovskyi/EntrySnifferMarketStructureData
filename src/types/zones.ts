import type { TimeframeCandles } from "./candles.js";

export type ZoneType = "support" | "resistance";

export interface ZoneOptions {
  swingLeft: number;
  swingRight: number;
  atrPeriod: number;
  zoneAtrMultiplier: number;
  minTouches: number;
  maxDistancePct: number;
  maxZoneWidthAtr: number;
}

export const DEFAULT_ZONE_OPTIONS: ZoneOptions = {
  swingLeft: 3,
  swingRight: 3,
  atrPeriod: 14,
  zoneAtrMultiplier: 0.5,
  minTouches: 2,
  maxDistancePct: 8,
  maxZoneWidthAtr: 1.5,
};

export interface DetectZonesRequest {
  symbol: string;
  timeframes: TimeframeCandles;
  options?: Partial<ZoneOptions>;
}

export interface SwingPoint {
  ts: number;
  price: number;
  index: number;
  volume: number;
}

export interface ZoneCandidate {
  type: ZoneType;
  timeframe: string;
  min: number;
  max: number;
  mid: number;
  touches: number;
  lastTouchTs: number;
  touchTimestamps: number[];
  touchVolumes: number[];
  touchIndices: number[];
}

export interface ScoredZone {
  id: string;
  type: ZoneType;
  timeframe: string;
  min: number;
  max: number;
  mid: number;
  touches: number;
  lastTouchTs: number;
  strength: number;
  distancePct: number;
  volumeScore: number;
  freshnessScore: number;
  touchScore: number;
  reason: string;
}

export interface DetectZonesResponse {
  symbol: string;
  currentPrice: number;
  zones: ScoredZone[];
}

export interface CachedZonesResponse extends DetectZonesResponse {
  source: "cache";
  timeframesUsed: string[];
}
