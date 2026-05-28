import type { Candle } from "../../types/candles.js";
import type { SwingPoint } from "../../types/zones.js";
import { round } from "../../utils/normalize.js";
import type { BosInfo } from "./types.js";

const CONFIRM_ATR = 0.3;
const MIN_BODY_RANGE_RATIO = 0.3;

export interface BosDetectionResult extends BosInfo {
  /** True when the body filter killed a candidate break. */
  bodyRangeFilterApplied: boolean;
}

function bodyRangeRatio(c: Candle): number {
  const range = c.high - c.low;
  if (range <= 0) return 0;
  const body = Math.abs(c.close - c.open);
  return body / range;
}

/**
 * Break of Structure detector.
 *
 * Bullish BOS: latest CLOSED candle's close exceeds the most recent confirmed
 *              swing high made BEFORE this candle.
 * Bearish BOS: latest CLOSED candle's close falls below the most recent
 *              confirmed swing low made BEFORE this candle.
 *
 * Filters:
 *   - confirmation: |close − level| / ATR ≥ 0.3 → marks `confirmed: true`
 *   - body / range ≥ 0.3 — wick-only breaks are rejected entirely
 *
 * NOTE: caller must pass only closed candles. swingRight confirmation lag
 * is preserved upstream by `detectSwings` — pivots within the last
 * `swingRight` bars are not produced.
 */
export function detectBOS(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[],
  atr: number
): BosDetectionResult {
  const empty: BosDetectionResult = {
    active: false,
    direction: "none",
    level: null,
    breakDistanceAtr: 0,
    confirmed: false,
    bodyRangeFilterApplied: false,
  };

  if (candles.length === 0 || atr <= 0) return empty;

  const lastIdx = candles.length - 1;
  const lastCandle = candles[lastIdx];
  const lastClose = lastCandle.close;

  // Restrict to swings strictly before the latest candle so we don't compare
  // a fresh pivot against itself.
  const highsBefore = highs.filter((h) => h.index < lastIdx);
  const lowsBefore = lows.filter((l) => l.index < lastIdx);

  const lastSwingHigh =
    highsBefore.length > 0 ? highsBefore[highsBefore.length - 1] : null;
  const lastSwingLow =
    lowsBefore.length > 0 ? lowsBefore[lowsBefore.length - 1] : null;

  const candidateBreakUp =
    lastSwingHigh !== null && lastClose > lastSwingHigh.price;
  const candidateBreakDown =
    lastSwingLow !== null && lastClose < lastSwingLow.price;

  if (!candidateBreakUp && !candidateBreakDown) return empty;

  const bodyRatio = bodyRangeRatio(lastCandle);
  if (bodyRatio < MIN_BODY_RANGE_RATIO) {
    return { ...empty, bodyRangeFilterApplied: true };
  }

  if (candidateBreakUp && lastSwingHigh) {
    const dist = (lastClose - lastSwingHigh.price) / atr;
    return {
      active: true,
      direction: "up",
      level: round(lastSwingHigh.price, 6),
      breakDistanceAtr: round(dist, 3),
      confirmed: dist >= CONFIRM_ATR,
      bodyRangeFilterApplied: false,
    };
  }

  if (candidateBreakDown && lastSwingLow) {
    const dist = (lastSwingLow.price - lastClose) / atr;
    return {
      active: true,
      direction: "down",
      level: round(lastSwingLow.price, 6),
      breakDistanceAtr: round(dist, 3),
      confirmed: dist >= CONFIRM_ATR,
      bodyRangeFilterApplied: false,
    };
  }

  return empty;
}

/**
 * Counts how many times price closed across the latest swing high or low
 * (forward scan from each swing). Used for diagnostics.
 */
export function countBosCandidates(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[]
): number {
  let count = 0;
  if (highs.length > 0) {
    const h = highs[highs.length - 1];
    for (let i = h.index + 1; i < candles.length; i++) {
      if (candles[i].close > h.price) {
        count++;
        break;
      }
    }
  }
  if (lows.length > 0) {
    const l = lows[lows.length - 1];
    for (let i = l.index + 1; i < candles.length; i++) {
      if (candles[i].close < l.price) {
        count++;
        break;
      }
    }
  }
  return count;
}

/**
 * Finds the candle index where the most recent BOS occurred (close
 * crossing the prevailing swing in trend direction).
 * Returns −1 when no break is found in the available history.
 */
export function findLastBosIndex(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[]
): number {
  let best = -1;
  if (highs.length > 0) {
    const lastH = highs[highs.length - 1];
    for (let i = lastH.index + 1; i < candles.length; i++) {
      if (candles[i].close > lastH.price) {
        best = i;
        break;
      }
    }
  }
  if (lows.length > 0) {
    const lastL = lows[lows.length - 1];
    for (let i = lastL.index + 1; i < candles.length; i++) {
      if (candles[i].close < lastL.price) {
        if (best < 0 || i < best) best = i;
        break;
      }
    }
  }
  return best;
}
