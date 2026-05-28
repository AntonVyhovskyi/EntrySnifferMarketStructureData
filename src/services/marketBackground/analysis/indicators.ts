import type { Candle } from "../../../types/candles.js";
import { getLatestAtr, calculateAtr } from "../../../utils/atr.js";
import { latestEma, latestRsi } from "../../../utils/indicators.js";
import { round } from "../../../utils/normalize.js";
import type { AssetIndicators } from "../types.js";

export function calculateAdx(candles: Candle[], period: number = 14): number | null {
  if (candles.length < period * 2) return null;

  const len = candles.length;
  const plusDm: number[] = [];
  const minusDm: number[] = [];
  const tr: number[] = [];

  for (let i = 1; i < len; i++) {
    const up = candles[i].high - candles[i - 1].high;
    const down = candles[i - 1].low - candles[i].low;
    plusDm.push(up > down && up > 0 ? up : 0);
    minusDm.push(down > up && down > 0 ? down : 0);
    const high = candles[i].high;
    const low = candles[i].low;
    const prevClose = candles[i - 1].close;
    tr.push(
      Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose))
    );
  }

  const smooth = (arr: number[], p: number): number[] => {
    const out: number[] = [];
    let sum = 0;
    for (let i = 0; i < p; i++) sum += arr[i];
    let val = sum;
    out.push(val);
    for (let i = p; i < arr.length; i++) {
      val = val - val / p + arr[i];
      out.push(val);
    }
    return out;
  };

  const smTr = smooth(tr, period);
  const smPlus = smooth(plusDm, period);
  const smMinus = smooth(minusDm, period);

  const dx: number[] = [];
  for (let i = 0; i < smTr.length; i++) {
    if (smTr[i] === 0) continue;
    const pdi = (100 * smPlus[i]) / smTr[i];
    const mdi = (100 * smMinus[i]) / smTr[i];
    const sumDi = pdi + mdi;
    dx.push(sumDi === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / sumDi);
  }

  if (dx.length < period) return null;

  let adx = dx.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dx.length; i++) {
    adx = (adx * (period - 1) + dx[i]) / period;
  }

  return round(adx, 2);
}

export function calculateVwap(candles: Candle[]): number | null {
  if (candles.length === 0) return null;
  let cumTpVol = 0;
  let cumVol = 0;
  for (const c of candles) {
    const tp = (c.high + c.low + c.close) / 3;
    cumTpVol += tp * c.volume;
    cumVol += c.volume;
  }
  if (cumVol <= 0) return null;
  return round(cumTpVol / cumVol, 6);
}

export function buildAssetIndicators(
  candles: Candle[],
  timeframe: string
): AssetIndicators {
  const closed = candles.filter((c) => c.isClosed);
  const lastClose = closed.length > 0 ? closed[closed.length - 1].close : null;

  const ema20 = latestEma(closed, 20);
  const ema50 = latestEma(closed, 50);
  const ema200 = latestEma(closed, 200);
  const rsi14 = latestRsi(closed, 14);
  const atr14 =
    closed.length >= 15 ? getLatestAtr(closed, 14) : null;
  const atrPct =
    atr14 !== null && lastClose !== null && lastClose > 0
      ? round((atr14 / lastClose) * 100, 4)
      : null;
  const adx14 = calculateAdx(closed, 14);
  const vwap = calculateVwap(closed.slice(-Math.min(closed.length, 96)));

  return {
    ema20: ema20 !== null ? round(ema20, 6) : null,
    ema50: ema50 !== null ? round(ema50, 6) : null,
    ema200: ema200 !== null ? round(ema200, 6) : null,
    rsi14: rsi14 !== null ? round(rsi14, 2) : null,
    atr14: atr14 !== null ? round(atr14, 6) : null,
    atrPct,
    adx14,
    vwap,
    timeframe,
  };
}

/** Session change % from first candle in series to last close. */
export function sessionChangePct(candles: Candle[]): number | null {
  if (candles.length < 2) return null;
  const first = candles[0].close;
  const last = candles[candles.length - 1].close;
  if (first <= 0) return null;
  return round(((last - first) / first) * 100, 4);
}

/** Recent volatility percentile proxy using ATR series. */
export function atrVolatilityLabel(
  candles: Candle[],
  atrPct: number | null
): "low" | "normal" | "high" {
  if (atrPct === null) return "normal";
  const series = calculateAtr(candles, 14);
  const valid = series.filter((v) => Number.isFinite(v)) as number[];
  if (valid.length < 10) {
    if (atrPct < 0.5) return "low";
    if (atrPct > 1.5) return "high";
    return "normal";
  }
  const latest = valid[valid.length - 1];
  const sorted = [...valid].sort((a, b) => a - b);
  const rank = sorted.findIndex((v) => v >= latest) / sorted.length;
  if (rank > 0.75 || atrPct > 1.5) return "high";
  if (rank < 0.25 || atrPct < 0.5) return "low";
  return "normal";
}
