import type { SwingPoint } from "../../types/zones.js";
import type { TrendState } from "./types.js";

/**
 * Detects the current trend state from swing pivots.
 * Uses the last two confirmed swing highs and lows.
 *
 * Adds two extra states beyond simple HH/HL:
 *   - compression: highs and lows tightening within < 0.3 ATR of each other
 *   - expansion: range widening beyond 2 ATR between consecutive pivots
 */
export function detectTrendState(
  highs: SwingPoint[],
  lows: SwingPoint[],
  atr: number
): TrendState {
  if (highs.length < 2 || lows.length < 2) return "mixed";

  const lastHigh = highs[highs.length - 1].price;
  const prevHigh = highs[highs.length - 2].price;
  const lastLow = lows[lows.length - 1].price;
  const prevLow = lows[lows.length - 2].price;

  const isHH = lastHigh > prevHigh;
  const isHL = lastLow > prevLow;

  if (isHH && isHL) return "HH_HL";
  if (!isHH && !isHL) return "LH_LL";

  if (atr > 0) {
    const highSpread = Math.abs(lastHigh - prevHigh);
    const lowSpread = Math.abs(lastLow - prevLow);

    if (highSpread < atr * 0.3 && lowSpread < atr * 0.3) return "compression";
    if (highSpread > atr * 2 || lowSpread > atr * 2) return "expansion";
  }

  return "mixed";
}

/**
 * Maps a TrendState to high-level direction used in MarketStructure.
 */
export function trendStateToDirection(
  state: TrendState,
  rangeActive: boolean
): "bullish" | "bearish" | "range" | "transition" {
  if (rangeActive) return "range";
  if (state === "HH_HL") return "bullish";
  if (state === "LH_LL") return "bearish";
  return "transition";
}
