import type { Candle } from "../../types/candles.js";
import type { SwingPoint } from "../../types/zones.js";
import { getLatestAtr } from "../../utils/atr.js";
import { latestEma, latestRsi } from "../../utils/indicators.js";
import { clamp01, round } from "../../utils/normalize.js";
import { detectSwings } from "../zones/swingDetector.js";
import {
  countBosCandidates,
  detectBOS,
  findLastBosIndex,
} from "./bosDetector.js";
import { detectCHOCH } from "./chochDetector.js";
import { detectRange } from "./rangeDetector.js";
import {
  detectTrendState,
  trendStateToDirection,
} from "./structureDetector.js";
import type {
  BosInfo,
  ChochInfo,
  Diagnostics,
  MarketStructure,
  MarketStructureInput,
  MarketStructureResult,
  QualityScores,
  RangeInfo,
  RiskFlag,
  StructureDirection,
  SwingInfo,
  TrendState,
} from "./types.js";

const MIN_CANDLES = 50;
const NEAR_LEVEL_ATR = 0.5;
const OVEREXTENDED_RSI_HIGH = 75;
const OVEREXTENDED_RSI_LOW = 25;
const FRESHNESS_HORIZON = 30;

const EMPTY_STRUCTURE: MarketStructure = {
  direction: "transition",
  score: 0,
  confidence: 0,
  trendState: "mixed",
  swing: {
    lastSwingHigh: null,
    prevSwingHigh: null,
    lastSwingLow: null,
    prevSwingLow: null,
    lastPivotTs: null,
  },
  bos: {
    active: false,
    direction: "none",
    level: null,
    breakDistanceAtr: 0,
    confirmed: false,
  },
  choch: { active: false, direction: "none", level: null },
  range: {
    active: false,
    high: null,
    low: null,
    mid: null,
    positionPct: null,
  },
  quality: {
    cleanTrend: 0,
    impulseStrength: 0,
    pullbackHealth: 0,
    wickNoise: 0,
    structureFreshness: 0,
  },
  riskFlags: [],
  summary: "Insufficient data",
};

function emptyDiagnostics(allCandlesLen: number, closedLen: number): Diagnostics {
  return {
    swingsDetected: { highs: 0, lows: 0 },
    bosCandidates: 0,
    chochCandidates: 0,
    barsSinceBos: null,
    barsSinceChoch: null,
    rangeReason: "insufficient_data",
    candleCount: allCandlesLen,
    closedCandleCount: closedLen,
    atrUsed: 0,
    bodyRangeFilterApplied: false,
    computedAt: Date.now(),
  };
}

function findLastChochIndex(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[]
): number {
  // Pessimistic scan: for each adjacent pair of swing-low pivots, see whether
  // a subsequent close crossed the most recent swing high (bullish CHOCH)
  // or vice versa. Used only for diagnostics.
  if (highs.length < 2 || lows.length < 2) return -1;
  for (let i = candles.length - 1; i > 0; i--) {
    const close = candles[i].close;
    const priorHighs = highs.filter((h) => h.index < i);
    const priorLows = lows.filter((l) => l.index < i);
    if (priorHighs.length >= 2 && priorLows.length >= 2) {
      const lh = priorHighs[priorHighs.length - 1].price;
      const ph = priorHighs[priorHighs.length - 2].price;
      const ll = priorLows[priorLows.length - 1].price;
      const pl = priorLows[priorLows.length - 2].price;
      const prevWasBearish = lh < ph && ll < pl;
      const prevWasBullish = lh > ph && ll > pl;
      if (prevWasBearish && close > lh) return i;
      if (prevWasBullish && close < ll) return i;
    }
  }
  return -1;
}

function countChochCandidates(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[]
): number {
  let count = 0;
  if (highs.length < 2 || lows.length < 2) return 0;
  for (let i = 0; i < candles.length; i++) {
    const priorHighs = highs.filter((h) => h.index < i);
    const priorLows = lows.filter((l) => l.index < i);
    if (priorHighs.length < 2 || priorLows.length < 2) continue;
    const close = candles[i].close;
    const lh = priorHighs[priorHighs.length - 1].price;
    const ph = priorHighs[priorHighs.length - 2].price;
    const ll = priorLows[priorLows.length - 1].price;
    const pl = priorLows[priorLows.length - 2].price;
    const prevBearish = lh < ph && ll < pl;
    const prevBullish = lh > ph && ll > pl;
    if (prevBearish && close > lh) count++;
    if (prevBullish && close < ll) count++;
  }
  return count;
}

function buildSwingInfo(
  highs: SwingPoint[],
  lows: SwingPoint[]
): SwingInfo {
  const lastSwingHigh = highs.at(-1) ?? null;
  const prevSwingHigh = highs.at(-2) ?? null;
  const lastSwingLow = lows.at(-1) ?? null;
  const prevSwingLow = lows.at(-2) ?? null;

  const pivotTimestamps: number[] = [];
  if (lastSwingHigh) pivotTimestamps.push(lastSwingHigh.ts);
  if (lastSwingLow) pivotTimestamps.push(lastSwingLow.ts);

  return {
    lastSwingHigh: lastSwingHigh ? round(lastSwingHigh.price, 6) : null,
    prevSwingHigh: prevSwingHigh ? round(prevSwingHigh.price, 6) : null,
    lastSwingLow: lastSwingLow ? round(lastSwingLow.price, 6) : null,
    prevSwingLow: prevSwingLow ? round(prevSwingLow.price, 6) : null,
    lastPivotTs:
      pivotTimestamps.length > 0 ? Math.max(...pivotTimestamps) : null,
  };
}

function computeCleanTrend(
  highs: SwingPoint[],
  lows: SwingPoint[]
): number {
  if (highs.length < 3 || lows.length < 3) return 0;
  const lastHighs = highs.slice(-3).map((s) => s.price);
  const lastLows = lows.slice(-3).map((s) => s.price);
  const monotonicUp = (a: number[]) => a[0] < a[1] && a[1] < a[2];
  const monotonicDown = (a: number[]) => a[0] > a[1] && a[1] > a[2];
  if (monotonicUp(lastHighs) && monotonicUp(lastLows)) return 1;
  if (monotonicDown(lastHighs) && monotonicDown(lastLows)) return 1;
  if (monotonicUp(lastHighs) || monotonicUp(lastLows)) return 0.5;
  if (monotonicDown(lastHighs) || monotonicDown(lastLows)) return 0.5;
  return 0;
}

function computeImpulseStrength(candles: Candle[], atr: number): number {
  if (candles.length < 10 || atr <= 0) return 0;
  const slice = candles.slice(-10);
  const first = slice[0].close;
  const last = slice[slice.length - 1].close;
  return clamp01(Math.abs(last - first) / (atr * 3));
}

function computePullbackHealth(
  highs: SwingPoint[],
  lows: SwingPoint[],
  currentPrice: number
): number {
  const lastH = highs.at(-1);
  const lastL = lows.at(-1);
  if (!lastH || !lastL) return 0;
  const range = Math.abs(lastH.price - lastL.price);
  if (range <= 0) return 0;

  const retracement =
    lastH.index > lastL.index
      ? (lastH.price - currentPrice) / range
      : (currentPrice - lastL.price) / range;

  if (retracement < 0) return 0;
  if (retracement >= 0.38 && retracement <= 0.62) return 1;
  if (retracement < 0.38) return clamp01(retracement / 0.38);
  return clamp01(1 - (retracement - 0.62) / 0.38);
}

function computeWickNoise(candles: Candle[]): number {
  const window = candles.slice(-20);
  if (window.length === 0) return 0;
  let total = 0;
  let count = 0;
  for (const c of window) {
    const total_range = c.high - c.low;
    if (total_range <= 0) continue;
    const body = Math.abs(c.close - c.open);
    total += (total_range - body) / total_range;
    count++;
  }
  return count > 0 ? clamp01(total / count) : 0;
}

function computeStructureFreshness(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[]
): number {
  const idx = findLastBosIndex(candles, highs, lows);
  if (idx < 0) return 0;
  const barsSince = candles.length - 1 - idx;
  return clamp01(1 - barsSince / FRESHNESS_HORIZON);
}

function computeQuality(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[],
  atr: number,
  currentPrice: number
): QualityScores {
  return {
    cleanTrend: round(computeCleanTrend(highs, lows), 4),
    impulseStrength: round(computeImpulseStrength(candles, atr), 4),
    pullbackHealth: round(
      computePullbackHealth(highs, lows, currentPrice),
      4
    ),
    wickNoise: round(computeWickNoise(candles), 4),
    structureFreshness: round(
      computeStructureFreshness(candles, highs, lows),
      4
    ),
  };
}

function computeEmaAlignmentScore(
  ema20: number | null,
  ema50: number | null,
  ema200: number | null,
  trendState: TrendState
): number {
  if (ema20 === null || ema50 === null) return 0.5;
  const bullishAligned = ema200 === null
    ? ema20 > ema50
    : ema20 > ema50 && ema50 > ema200;
  const bearishAligned = ema200 === null
    ? ema20 < ema50
    : ema20 < ema50 && ema50 < ema200;
  if (trendState === "HH_HL") return bullishAligned ? 1 : 0;
  if (trendState === "LH_LL") return bearishAligned ? 1 : 0;
  return 0.5;
}

function structureScore(state: TrendState, rangeActive: boolean): number {
  if (rangeActive) return 0.2;
  if (state === "HH_HL" || state === "LH_LL") return 1;
  if (state === "expansion") return 0.7;
  if (state === "compression") return 0.4;
  return 0.3;
}

function bosScore(bos: BosInfo): number {
  if (!bos.active) return 0;
  return bos.confirmed ? 1 : 0.5;
}

function computeFinalScore(
  state: TrendState,
  rangeActive: boolean,
  bos: BosInfo,
  emaAlign: number,
  impulse: number,
  htfAgreement: number
): number {
  const raw =
    0.3 * structureScore(state, rangeActive) +
    0.25 * bosScore(bos) +
    0.15 * emaAlign +
    0.15 * impulse +
    0.15 * clamp01(htfAgreement);
  return Math.round(clamp01(raw) * 100);
}

function computeRiskFlags(input: {
  candles: Candle[];
  trendState: TrendState;
  direction: StructureDirection;
  rangeInfo: RangeInfo;
  bos: BosInfo;
  choch: ChochInfo;
  atr: number;
  rsi: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  currentPrice: number;
  nearestSupportPrice?: number | null;
  nearestResistancePrice?: number | null;
}): RiskFlag[] {
  const flags = new Set<RiskFlag>();

  if (input.trendState === "mixed" || input.choch.active) {
    flags.add("mixed_structure");
  }

  if (input.rangeInfo.active) {
    flags.add("range_market");
  }

  if (input.bos.active && !input.bos.confirmed) {
    flags.add("weak_break");
  }

  if (input.rsi !== null) {
    if (
      (input.direction === "bullish" && input.rsi >= OVEREXTENDED_RSI_HIGH) ||
      (input.direction === "bearish" && input.rsi <= OVEREXTENDED_RSI_LOW)
    ) {
      flags.add("overextended");
    }
  }

  if (input.atr > 0 && input.ema20 !== null) {
    const distFromEma = Math.abs(input.currentPrice - input.ema20) / input.atr;
    if (
      distFromEma > 2 &&
      (input.direction === "bullish" || input.direction === "bearish")
    ) {
      flags.add("late_entry");
    }
  }

  if (
    input.nearestSupportPrice != null &&
    input.atr > 0 &&
    Math.abs(input.currentPrice - input.nearestSupportPrice) <
      NEAR_LEVEL_ATR * input.atr
  ) {
    flags.add("near_support");
  }

  if (
    input.nearestResistancePrice != null &&
    input.atr > 0 &&
    Math.abs(input.currentPrice - input.nearestResistancePrice) <
      NEAR_LEVEL_ATR * input.atr
  ) {
    flags.add("near_resistance");
  }

  return [...flags];
}

function buildSummary(
  direction: StructureDirection,
  trendState: TrendState,
  bos: BosInfo,
  choch: ChochInfo,
  rangeActive: boolean,
  score: number,
  flags: RiskFlag[]
): string {
  if (rangeActive) {
    return `Range market (score ${score}, ${trendState}); flags: ${flags.join(", ") || "none"}`;
  }
  const parts: string[] = [];
  parts.push(`${direction} ${trendState} (score ${score})`);
  if (bos.active) {
    parts.push(
      `BOS ${bos.direction} ${bos.confirmed ? "confirmed" : "weak"} ${bos.breakDistanceAtr} ATR`
    );
  }
  if (choch.active) parts.push(`CHOCH ${choch.direction}`);
  if (flags.length) parts.push(`flags: ${flags.join(", ")}`);
  return parts.join("; ");
}

function computeConfidence(
  closedCount: number,
  trendState: TrendState,
  quality: QualityScores,
  riskFlagCount: number,
  bos: BosInfo,
  rangeActive: boolean
): number {
  const dataSufficiency = clamp01(closedCount / 200);

  let stateClarity = 0;
  if (trendState === "HH_HL" || trendState === "LH_LL") stateClarity = 1;
  else if (trendState === "expansion") stateClarity = 0.6;
  else if (trendState === "compression") stateClarity = 0.4;
  else stateClarity = 0.3;
  if (rangeActive) stateClarity = Math.max(stateClarity, 0.7);

  const cleanness = (quality.cleanTrend + (1 - quality.wickNoise)) / 2;
  const flagsPenalty = clamp01(1 - riskFlagCount / 5);
  const bosBoost = bos.active && bos.confirmed ? 0.15 : 0;

  const raw =
    0.25 * dataSufficiency +
    0.25 * cleanness +
    0.2 * stateClarity +
    0.15 * flagsPenalty +
    0.15 * quality.structureFreshness +
    bosBoost;

  return Math.round(clamp01(raw) * 100);
}

/**
 * Builds full MarketStructure + diagnostics from closed candles.
 *
 * Lookahead-bias safety:
 *   - Only closed candles are used (`filter(c => c.isClosed)`).
 *   - swingRight produces confirmation lag — pivots within the last
 *     `swingRight` bars are not produced; this is not a future leak.
 *   - BOS / CHOCH read only the last closed candle's close vs. swings
 *     made strictly BEFORE that candle.
 */
export function buildMarketStructure(
  input: MarketStructureInput
): MarketStructureResult {
  const allCandles = input.candles ?? [];
  const closed = allCandles.filter((c) => c.isClosed);

  if (closed.length < MIN_CANDLES) {
    return {
      marketStructure: { ...EMPTY_STRUCTURE },
      diagnostics: emptyDiagnostics(allCandles.length, closed.length),
    };
  }

  const swingLeft = input.options?.swingLeft ?? 3;
  const swingRight = input.options?.swingRight ?? 3;
  const atrPeriod = input.options?.atrPeriod ?? 14;

  const { highs, lows } = detectSwings(closed, { swingLeft, swingRight });

  const atr =
    input.atr ??
    (closed.length >= atrPeriod + 1 ? getLatestAtr(closed, atrPeriod) : 0);

  const trendState = detectTrendState(highs, lows, atr);
  const rangeResult = detectRange(
    closed,
    input.ema20 ?? latestEma(closed, 20),
    input.ema50 ?? latestEma(closed, 50),
    atr
  );
  const rangeInfo: RangeInfo = {
    active: rangeResult.active,
    high: rangeResult.high,
    low: rangeResult.low,
    mid: rangeResult.mid,
    positionPct: rangeResult.positionPct,
  };

  const direction = trendStateToDirection(trendState, rangeInfo.active);
  const bosResult = detectBOS(closed, highs, lows, atr);
  const bos: BosInfo = {
    active: bosResult.active,
    direction: bosResult.direction,
    level: bosResult.level,
    breakDistanceAtr: bosResult.breakDistanceAtr,
    confirmed: bosResult.confirmed,
  };
  const choch = detectCHOCH(closed, highs, lows);

  const swing = buildSwingInfo(highs, lows);

  const ema20 = input.ema20 ?? latestEma(closed, 20);
  const ema50 = input.ema50 ?? latestEma(closed, 50);
  const ema200 = input.ema200 ?? latestEma(closed, 200);
  const rsi = input.rsi ?? latestRsi(closed, 14);

  const currentPrice = closed[closed.length - 1].close;
  const quality = computeQuality(closed, highs, lows, atr, currentPrice);

  const emaAlign = computeEmaAlignmentScore(ema20, ema50, ema200, trendState);
  const score = computeFinalScore(
    trendState,
    rangeInfo.active,
    bos,
    emaAlign,
    quality.impulseStrength,
    input.htfAgreement ?? 0.5
  );

  const flags = computeRiskFlags({
    candles: closed,
    trendState,
    direction,
    rangeInfo,
    bos,
    choch,
    atr,
    rsi,
    ema20,
    ema50,
    ema200,
    currentPrice,
    nearestSupportPrice: input.nearestSupportPrice,
    nearestResistancePrice: input.nearestResistancePrice,
  });

  const confidence = computeConfidence(
    closed.length,
    trendState,
    quality,
    flags.length,
    bos,
    rangeInfo.active
  );

  const summary = buildSummary(
    direction,
    trendState,
    bos,
    choch,
    rangeInfo.active,
    score,
    flags
  );

  const lastBosIdx = findLastBosIndex(closed, highs, lows);
  const lastChochIdx = findLastChochIndex(closed, highs, lows);
  const lastIdx = closed.length - 1;

  const diagnostics: Diagnostics = {
    swingsDetected: { highs: highs.length, lows: lows.length },
    bosCandidates: countBosCandidates(closed, highs, lows),
    chochCandidates: countChochCandidates(closed, highs, lows),
    barsSinceBos: lastBosIdx >= 0 ? lastIdx - lastBosIdx : null,
    barsSinceChoch: lastChochIdx >= 0 ? lastIdx - lastChochIdx : null,
    rangeReason: rangeResult.reason,
    candleCount: allCandles.length,
    closedCandleCount: closed.length,
    atrUsed: round(atr, 6),
    bodyRangeFilterApplied: bosResult.bodyRangeFilterApplied,
    computedAt: Date.now(),
  };

  return {
    marketStructure: {
      direction,
      score,
      confidence,
      trendState,
      swing,
      bos,
      choch,
      range: rangeInfo,
      quality,
      riskFlags: flags,
      summary,
    },
    diagnostics,
  };
}
