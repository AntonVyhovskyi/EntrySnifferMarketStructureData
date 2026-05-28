import type { Candle } from "../../types/candles.js";
import type { SwingPoint } from "../../types/zones.js";
import { round } from "../../utils/normalize.js";
import type { ChochInfo, TrendState } from "./types.js";

function trendStateOf(
  highs: SwingPoint[],
  lows: SwingPoint[]
): TrendState {
  if (highs.length < 2 || lows.length < 2) return "mixed";
  const lh = highs[highs.length - 1].price;
  const ph = highs[highs.length - 2].price;
  const ll = lows[lows.length - 1].price;
  const pl = lows[lows.length - 2].price;
  if (lh > ph && ll > pl) return "HH_HL";
  if (lh < ph && ll < pl) return "LH_LL";
  return "mixed";
}

/**
 * Change of Character detector.
 *
 * Bullish CHOCH: previous trend was LH_LL (bearish) AND the latest close
 *                breaks the most recent prior swing high.
 * Bearish CHOCH: previous trend was HH_HL (bullish) AND the latest close
 *                breaks the most recent prior swing low.
 *
 * "Previous trend" is computed from swings excluding the most recent pivot,
 * so the test reflects the state BEFORE the potential reversal.
 */
export function detectCHOCH(
  candles: Candle[],
  highs: SwingPoint[],
  lows: SwingPoint[]
): ChochInfo {
  const empty: ChochInfo = { active: false, direction: "none", level: null };
  if (candles.length === 0) return empty;

  const lastClose = candles[candles.length - 1].close;

  const earlierHighs = highs.slice(0, -1);
  const earlierLows = lows.slice(0, -1);
  const prevState = trendStateOf(earlierHighs, earlierLows);

  if (
    prevState === "LH_LL" &&
    earlierHighs.length > 0 &&
    lastClose > earlierHighs[earlierHighs.length - 1].price
  ) {
    return {
      active: true,
      direction: "up",
      level: round(earlierHighs[earlierHighs.length - 1].price, 6),
    };
  }

  if (
    prevState === "HH_HL" &&
    earlierLows.length > 0 &&
    lastClose < earlierLows[earlierLows.length - 1].price
  ) {
    return {
      active: true,
      direction: "down",
      level: round(earlierLows[earlierLows.length - 1].price, 6),
    };
  }

  return empty;
}
