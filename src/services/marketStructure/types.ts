export type StructureDirection =
  | "bullish"
  | "bearish"
  | "range"
  | "transition";

export type TrendState =
  | "HH_HL"
  | "LH_LL"
  | "mixed"
  | "compression"
  | "expansion";

export type BreakDirection = "up" | "down" | "none";

export interface SwingInfo {
  lastSwingHigh: number | null;
  prevSwingHigh: number | null;
  lastSwingLow: number | null;
  prevSwingLow: number | null;
  lastPivotTs: number | null;
}

export interface BosInfo {
  active: boolean;
  direction: BreakDirection;
  level: number | null;
  breakDistanceAtr: number;
  confirmed: boolean;
}

export interface ChochInfo {
  active: boolean;
  direction: BreakDirection;
  level: number | null;
}

export interface RangeInfo {
  active: boolean;
  high: number | null;
  low: number | null;
  mid: number | null;
  positionPct: number | null;
}

export interface QualityScores {
  cleanTrend: number;
  impulseStrength: number;
  pullbackHealth: number;
  wickNoise: number;
  structureFreshness: number;
}

export type RiskFlag =
  | "late_entry"
  | "near_resistance"
  | "near_support"
  | "mixed_structure"
  | "weak_break"
  | "overextended"
  | "range_market";

export interface MarketStructure {
  direction: StructureDirection;
  /** Setup-quality score 0..100 (how good the structure is for entry). */
  score: number;
  /** Independent certainty 0..100 (how confident we are in the read). */
  confidence: number;
  trendState: TrendState;
  swing: SwingInfo;
  bos: BosInfo;
  choch: ChochInfo;
  range: RangeInfo;
  quality: QualityScores;
  riskFlags: RiskFlag[];
  summary: string;
}

export interface Diagnostics {
  swingsDetected: { highs: number; lows: number };
  bosCandidates: number;
  chochCandidates: number;
  barsSinceBos: number | null;
  barsSinceChoch: number | null;
  rangeReason: string;
  candleCount: number;
  closedCandleCount: number;
  atrUsed: number;
  bodyRangeFilterApplied: boolean;
  computedAt: number;
  cacheHit?: boolean;
}

export interface MarketStructureResult {
  marketStructure: MarketStructure;
  diagnostics: Diagnostics;
}

export interface MarketStructureOptions {
  swingLeft?: number;
  swingRight?: number;
  atrPeriod?: number;
}

export interface MarketStructureInput {
  candles: import("../../types/candles.js").Candle[];
  ema20?: number | null;
  ema50?: number | null;
  ema200?: number | null;
  rsi?: number | null;
  atr?: number | null;
  /** Optional: support price near current to enable near_support flag. */
  nearestSupportPrice?: number | null;
  /** Optional: resistance price near current to enable near_resistance flag. */
  nearestResistancePrice?: number | null;
  /** Higher-timeframe direction agreement 0..1. */
  htfAgreement?: number;
  options?: MarketStructureOptions;
}
