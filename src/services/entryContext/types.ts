import type { LevelsResult, LevelEntry } from "../marketSnapshot/levelsBuilder.js";
import type { NearestZone, NearestZones } from "../marketSnapshot/nearestZones.js";
import type { TimeframeMetrics } from "../marketSnapshot/snapshotBuilder.js";

export type MarketPhase =
  | "trend"
  | "pullback"
  | "range"
  | "compression"
  | "breakout"
  | "transition";

export type EntryDirection = "long" | "short" | "neutral";

export type VolatilityRisk = "low" | "medium" | "high";

export interface MarketState {
  phase: MarketPhase;
  direction: EntryDirection;
  /** HTF marketStructure.score (0..100). */
  quality: number;
}

export interface ZoneContext {
  isInsideSupport: boolean;
  isInsideResistance: boolean;
  nearestStrongSupport: LevelEntry | null;
  nearestStrongResistance: LevelEntry | null;
  /** Distance from price to nearestStrongSupport in ATR units. */
  supportDistanceAtr: number | null;
  /** Distance from price to nearestStrongResistance in ATR units. */
  resistanceDistanceAtr: number | null;
  zoneCompression: boolean;
}

export interface StructureLevels {
  bullishBreakLevel: number | null;
  bearishBreakLevel: number | null;
  longInvalidation: number | null;
  shortInvalidation: number | null;
  lastSwingHigh: number | null;
  lastSwingLow: number | null;
  prevSwingHigh: number | null;
  prevSwingLow: number | null;
}

export interface RetestZone {
  low: number;
  high: number;
  mid: number;
}

export interface RetestAreas {
  longRetestZone: RetestZone | null;
  shortRetestZone: RetestZone | null;
  /** Width reference in absolute price units (0.5 × HTF ATR). */
  atrWidth: number;
}

export interface EntryConditions {
  long: string[];
  short: string[];
}

export interface TargetCandidates {
  tp1: NearestZone | LevelEntry | null;
  tp2: NearestZone | LevelEntry | null;
  tp3: NearestZone | LevelEntry | null;
  resistanceTargets: LevelEntry[];
  supportTargets: LevelEntry[];
}

export interface RiskModel {
  estimatedRiskReward: number | null;
  volatilityRisk: VolatilityRisk;
  distanceToInvalidationAtr: number | null;
  distanceToTargetAtr: number | null;
}

export interface EntryContext {
  marketState: MarketState;
  zoneContext: ZoneContext;
  structureLevels: StructureLevels;
  retestAreas: RetestAreas;
  entryConditions: EntryConditions;
  targetCandidates: TargetCandidates;
  riskModel: RiskModel;
}

export interface BuildEntryContextInput {
  currentPrice: number;
  multiTimeframeSnapshot: Record<string, TimeframeMetrics>;
  nearest: NearestZones;
  levels: LevelsResult;
  /** From agent summary (long/short/neutral/mixed). */
  agentDirection: "long" | "short" | "neutral" | "mixed";
}
