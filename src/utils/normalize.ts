import {
  DEFAULT_ZONE_OPTIONS,
  type ZoneOptions,
} from "../types/zones.js";

const TIMEFRAME_WEIGHTS: Record<string, number> = {
  "1m": 0.7,
  "5m": 0.9,
  "15m": 1.1,
  "1h": 1.4,
  "4h": 1.8,
};

export function mergeOptions(partial?: Partial<ZoneOptions>): ZoneOptions {
  return { ...DEFAULT_ZONE_OPTIONS, ...partial };
}

export function getTimeframeWeight(timeframe: string): number {
  return TIMEFRAME_WEIGHTS[timeframe] ?? 1.0;
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function round(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
