export interface Candle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isClosed: boolean;
}

export type TimeframeKey = string;

export interface TimeframeCandles {
  [timeframe: TimeframeKey]: Candle[];
}

export interface GetCandlesOptions {
  limit?: number;
  closedOnly?: boolean;
}

export function isValidNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isValidCandle(c: Candle): boolean {
  return (
    isValidNumber(c.ts) &&
    isValidNumber(c.open) &&
    isValidNumber(c.high) &&
    isValidNumber(c.low) &&
    isValidNumber(c.close) &&
    isValidNumber(c.volume) &&
    c.high >= c.low &&
    c.volume >= 0
  );
}

export function sanitizeCandles(candles: Candle[]): Candle[] {
  return candles
    .filter(isValidCandle)
    .map((c) => ({
      ...c,
      isClosed: c.isClosed ?? true,
    }));
}

export function filterClosedCandles(candles: Candle[]): Candle[] {
  return candles.filter((c) => c.isClosed);
}
