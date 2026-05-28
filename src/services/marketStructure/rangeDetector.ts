import type { Candle } from "../../types/candles.js";
import { round } from "../../utils/normalize.js";
import type { RangeInfo } from "./types.js";

const LOOKBACK = 15;
const ADX_PROXY_THRESHOLD = 20;
const EMA_FLAT_ATR_RATIO = 0.5;
const MAX_RANGE_ATR = 2;

export interface RangeDetectionResult extends RangeInfo {
  reason: string;
}

/**
 * Lightweight range detector — no full ADX computation, just a proxy:
 *
 *   range_score = (high − low) / (LOOKBACK × ATR) × 100
 *
 * Range is enabled when both:
 *   (ADX proxy < 20  OR  EMA20/50 are flat within 0.5 × ATR)
 *   AND  last 15 candles fit inside ≤ 2 × ATR
 *
 * `reason` always describes the decision (for diagnostics).
 */
export function detectRange(
  candles: Candle[],
  ema20: number | null,
  ema50: number | null,
  atr: number
): RangeDetectionResult {
  const empty: RangeDetectionResult = {
    active: false,
    high: null,
    low: null,
    mid: null,
    positionPct: null,
    reason: "insufficient_data",
  };

  if (candles.length < LOOKBACK) {
    return { ...empty, reason: `need_${LOOKBACK}_candles_got_${candles.length}` };
  }
  if (atr <= 0) {
    return { ...empty, reason: "atr_unavailable" };
  }

  const window = candles.slice(-LOOKBACK);
  const high = Math.max(...window.map((c) => c.high));
  const low = Math.min(...window.map((c) => c.low));
  const range = high - low;
  const fitsInAtr = range <= MAX_RANGE_ATR * atr;

  const adxProxy = (range / (LOOKBACK * atr)) * 100;
  const weakTrend = adxProxy < ADX_PROXY_THRESHOLD;

  let emaFlat = false;
  if (ema20 !== null && ema50 !== null) {
    emaFlat = Math.abs(ema20 - ema50) < EMA_FLAT_ATR_RATIO * atr;
  }

  const active = (weakTrend || emaFlat) && fitsInAtr;
  const decisionParts: string[] = [];
  decisionParts.push(`adxProxy=${round(adxProxy, 2)}`);
  decisionParts.push(`weakTrend=${weakTrend}`);
  decisionParts.push(`emaFlat=${emaFlat}`);
  decisionParts.push(`fitsIn2Atr=${fitsInAtr}`);
  const reason = active
    ? `range_active(${decisionParts.join(",")})`
    : `range_inactive(${decisionParts.join(",")})`;

  if (!active) {
    return { ...empty, reason };
  }

  const lastClose = candles[candles.length - 1].close;
  const positionPct = range > 0 ? ((lastClose - low) / range) * 100 : 50;

  return {
    active: true,
    high: round(high, 4),
    low: round(low, 4),
    mid: round((high + low) / 2, 4),
    positionPct: round(positionPct, 2),
    reason,
  };
}
