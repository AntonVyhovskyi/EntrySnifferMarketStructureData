import type { Candle } from "../../types/candles.js";
import type { SwingPoint } from "../../types/zones.js";

export interface SwingDetectionOptions {
  swingLeft: number;
  swingRight: number;
}

/**
 * Detects swing highs and swing lows on a closed-candle series.
 *
 * swingRight is confirmation lag: a pivot at index i is only known after
 * `swingRight` additional candles have printed. The last `swingRight` bars
 * cannot produce confirmed swings yet. This is not future leakage in live
 * mode — the pivot is confirmed only after N candles close.
 */
export function detectSwings(
  candles: Candle[],
  options: SwingDetectionOptions
): { highs: SwingPoint[]; lows: SwingPoint[] } {
  const { swingLeft, swingRight } = options;
  const highs: SwingPoint[] = [];
  const lows: SwingPoint[] = [];

  const start = swingLeft;
  const end = candles.length - swingRight;

  for (let i = start; i < end; i++) {
    const candle = candles[i];

    let isSwingHigh = true;
    let isSwingLow = true;

    for (let j = i - swingLeft; j <= i + swingRight; j++) {
      if (j === i) continue;
      if (candles[j].high >= candle.high) isSwingHigh = false;
      if (candles[j].low <= candle.low) isSwingLow = false;
    }

    if (isSwingHigh) {
      highs.push({
        ts: candle.ts,
        price: candle.high,
        index: i,
        volume: candle.volume,
      });
    }

    if (isSwingLow) {
      lows.push({
        ts: candle.ts,
        price: candle.low,
        index: i,
        volume: candle.volume,
      });
    }
  }

  return { highs, lows };
}
