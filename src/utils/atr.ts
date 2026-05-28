import type { Candle } from "../types/candles.js";

/**
 * Wilder's Average True Range.
 * Returns an array aligned with candles; early values are NaN until period is filled.
 */
export function calculateAtr(candles: Candle[], period: number): number[] {
  const len = candles.length;
  const atr: number[] = new Array(len).fill(NaN);

  if (len < 2 || period < 1) {
    return atr;
  }

  const trueRanges: number[] = [];
  for (let i = 1; i < len; i++) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trueRanges.push(tr);
  }

  if (trueRanges.length < period) {
    return atr;
  }

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += trueRanges[i];
  }
  let prevAtr = sum / period;
  atr[period] = prevAtr;

  for (let i = period + 1; i < len; i++) {
    const tr = trueRanges[i - 1];
    prevAtr = (prevAtr * (period - 1) + tr) / period;
    atr[i] = prevAtr;
  }

  return atr;
}

export function getLatestAtr(candles: Candle[], period: number): number {
  const series = calculateAtr(candles, period);
  for (let i = series.length - 1; i >= 0; i--) {
    if (Number.isFinite(series[i])) {
      return series[i];
    }
  }
  const last = candles[candles.length - 1];
  return Math.max(last.high - last.low, last.close * 0.001);
}
