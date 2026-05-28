/**
 * Generates example/sample-request.json with synthetic OHLCV
 * containing repeated support (~85) and resistance (~88) reactions.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Candle } from "../src/types/candles.js";

function buildCandles(
  count: number,
  startTs: number,
  intervalMs: number,
  basePrice: number
): Candle[] {
  const candles: Candle[] = [];
  let price = basePrice;

  for (let i = 0; i < count; i++) {
    const phase = i % 24;
    let bias = 0;

    if (phase < 6) bias = -0.15;
    else if (phase < 12) bias = 0.2;
    else if (phase < 18) bias = -0.12;
    else bias = 0.08;

    if (price < 84.85) bias = Math.abs(bias) + 0.25;
    if (price > 88.1) bias = -Math.abs(bias) - 0.2;

    const noise = Math.sin(i * 0.7) * 0.08 + Math.cos(i * 0.23) * 0.05;
    const open = price;
    const close = price + bias + noise;
    const high = Math.max(open, close) + 0.12 + Math.random() * 0.08;
    const low = Math.min(open, close) - 0.12 - Math.random() * 0.08;
    const volume = 800 + Math.abs(bias) * 2500 + Math.random() * 400;

    candles.push({
      ts: startTs + i * intervalMs,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume: round(volume, 2),
    });

    price = close;
  }

  return candles;
}

function round(n: number, d = 4): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

const payload = {
  symbol: "SOLUSD",
  timeframes: {
    "1m": buildCandles(120, 1779000000000, 60_000, 86.5),
    "5m": buildCandles(100, 1779000000000, 300_000, 86.5),
    "15m": buildCandles(80, 1779000000000, 900_000, 86.5),
    "1h": buildCandles(60, 1779000000000, 3_600_000, 86.5),
  },
  options: {
    swingLeft: 3,
    swingRight: 3,
    atrPeriod: 14,
    zoneAtrMultiplier: 0.5,
    minTouches: 2,
    maxDistancePct: 8,
    maxZoneWidthAtr: 1.5,
  },
};

const outDir = join(process.cwd(), "examples");
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "sample-request.json");
writeFileSync(outPath, JSON.stringify(payload, null, 2));
console.log(`Wrote ${outPath}`);
