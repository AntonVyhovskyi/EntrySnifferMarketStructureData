import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Candle } from "../../types/candles.js";
import { buildMarketStructure } from "./marketStructureBuilder.js";

function candle(
  ts: number,
  open: number,
  close: number,
  options: Partial<Pick<Candle, "high" | "low" | "volume" | "isClosed">> = {}
): Candle {
  const high = options.high ?? Math.max(open, close) + 0.1;
  const low = options.low ?? Math.min(open, close) - 0.1;
  return {
    ts,
    open,
    high,
    low,
    close,
    volume: options.volume ?? 1000,
    isClosed: options.isClosed ?? true,
  };
}

/**
 * Deterministic bullish zigzag — each up-leg makes a higher high,
 * each down-leg makes a higher low.
 */
function generateBullishTrend(legs = 10): Candle[] {
  const candles: Candle[] = [];
  let ts = 1_700_000_000_000;
  let price = 100;
  for (let leg = 0; leg < legs; leg++) {
    const upTarget = 100 + (leg + 1) * 4;
    const upStep = (upTarget - price) / 5;
    for (let i = 0; i < 5; i++) {
      const next = price + upStep;
      candles.push({
        ts,
        open: price,
        high: next + 0.15,
        low: price - 0.05,
        close: next,
        volume: 1000,
        isClosed: true,
      });
      ts += 60_000;
      price = next;
    }
    const downTarget = upTarget - 2 + leg * 0.5;
    const downStep = (downTarget - price) / 5;
    for (let i = 0; i < 5; i++) {
      const next = price + downStep;
      candles.push({
        ts,
        open: price,
        high: price + 0.05,
        low: next - 0.15,
        close: next,
        volume: 1000,
        isClosed: true,
      });
      ts += 60_000;
      price = next;
    }
  }
  return candles;
}

function generateBearishTrend(legs = 10): Candle[] {
  const candles: Candle[] = [];
  let ts = 1_700_000_000_000;
  let price = 200;
  for (let leg = 0; leg < legs; leg++) {
    const downTarget = 200 - (leg + 1) * 4;
    const downStep = (downTarget - price) / 5;
    for (let i = 0; i < 5; i++) {
      const next = price + downStep;
      candles.push({
        ts,
        open: price,
        high: price + 0.05,
        low: next - 0.15,
        close: next,
        volume: 1000,
        isClosed: true,
      });
      ts += 60_000;
      price = next;
    }
    const upTarget = downTarget + 2 - leg * 0.5;
    const upStep = (upTarget - price) / 5;
    for (let i = 0; i < 5; i++) {
      const next = price + upStep;
      candles.push({
        ts,
        open: price,
        high: next + 0.15,
        low: price - 0.05,
        close: next,
        volume: 1000,
        isClosed: true,
      });
      ts += 60_000;
      price = next;
    }
  }
  return candles;
}

function generateRange(n = 100): Candle[] {
  const candles: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const wave = Math.sin(i * 0.6) * 0.5;
    const open = 100 + wave;
    const close = 100 + Math.sin(i * 0.6 + 0.3) * 0.5;
    candles.push(
      candle(i * 60_000, open, close, {
        high: 100.6,
        low: 99.4,
      })
    );
  }
  return candles;
}

function generateBosUpTrend(): Candle[] {
  const base = generateBullishTrend(10);
  const last = base[base.length - 1];
  const breakoutClose = last.close + 50;
  base.push(
    candle(last.ts + 60_000, last.close, breakoutClose, {
      high: breakoutClose + 0.1,
      low: last.close - 0.1,
    })
  );
  return base;
}

/** Many equal highs (flat ceiling) with rising lows below. */
function generateEqualHighs(n = 100): Candle[] {
  const candles: Candle[] = [];
  let ts = 1_700_000_000_000;
  const ceiling = 100;
  for (let i = 0; i < n; i++) {
    const low = 98 + (i % 10) * 0.02;
    const open = 99 + Math.sin(i * 0.5) * 0.3;
    const close = 99 + Math.cos(i * 0.5) * 0.3;
    candles.push({
      ts,
      open,
      high: ceiling,
      low,
      close,
      volume: 1000,
      isClosed: true,
    });
    ts += 60_000;
  }
  return candles;
}

/** Many equal lows (flat floor). */
function generateEqualLows(n = 100): Candle[] {
  const candles: Candle[] = [];
  let ts = 1_700_000_000_000;
  const floor = 100;
  for (let i = 0; i < n; i++) {
    const high = 102 - (i % 10) * 0.02;
    const open = 101 + Math.sin(i * 0.5) * 0.3;
    const close = 101 + Math.cos(i * 0.5) * 0.3;
    candles.push({
      ts,
      open,
      high,
      low: floor,
      close,
      volume: 1000,
      isClosed: true,
    });
    ts += 60_000;
  }
  return candles;
}

/** Extremely low volatility — micro range, ATR near zero. */
function generateLowVolatility(n = 100): Candle[] {
  const candles: Candle[] = [];
  let ts = 1_700_000_000_000;
  for (let i = 0; i < n; i++) {
    const base = 100;
    const noise = (i % 2 === 0 ? 1 : -1) * 0.001;
    candles.push({
      ts,
      open: base,
      high: base + 0.002,
      low: base - 0.002,
      close: base + noise,
      volume: 1000,
      isClosed: true,
    });
    ts += 60_000;
  }
  return candles;
}

/**
 * Bullish trend that ends with a long lower wick wash-out: body is tiny,
 * but the wick briefly punctures the previous swing low. False reversal —
 * BOS down should NOT trigger (body filter), and structure should remain
 * bullish.
 */
function generateFakeReversal(): Candle[] {
  const base = generateBullishTrend(10);
  const lastReal = base[base.length - 1];
  const swingLow = Math.min(...base.map((c) => c.low));
  base.push({
    ts: lastReal.ts + 60_000,
    open: lastReal.close,
    high: lastReal.close + 0.4,
    low: swingLow - 30, // deep wick below previous swing low
    close: lastReal.close - 0.05, // closes near open — wick rejection
    volume: 1000,
    isClosed: true,
  });
  return base;
}

/** Last candle is a huge upper wick with tiny body (rejection). */
function generateExtremeWick(): Candle[] {
  const base = generateBullishTrend(10);
  const lastReal = base[base.length - 1];
  const swingHigh = Math.max(...base.map((c) => c.high));
  base.push({
    ts: lastReal.ts + 60_000,
    open: lastReal.close,
    high: swingHigh + 30, // huge wick blasts past previous high
    low: lastReal.close - 0.5,
    close: lastReal.close + 0.05, // body is tiny: closes near open
    volume: 1000,
    isClosed: true,
  });
  return base;
}

describe("buildMarketStructure", () => {
  test("returns empty structure when candle count < 50", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBullishTrend(2),
    });
    assert.equal(marketStructure.summary, "Insufficient data");
    assert.equal(marketStructure.score, 0);
    assert.equal(marketStructure.trendState, "mixed");
    assert.equal(marketStructure.confidence, 0);
  });

  test("detects bullish trend (HH_HL)", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBullishTrend(12),
    });
    assert.equal(marketStructure.trendState, "HH_HL");
    assert.equal(marketStructure.direction, "bullish");
    assert.ok(marketStructure.score > 30, `score too low: ${marketStructure.score}`);
    assert.ok(marketStructure.swing.lastSwingHigh !== null);
    assert.ok(marketStructure.swing.lastSwingLow !== null);
  });

  test("detects bearish trend (LH_LL)", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBearishTrend(12),
    });
    assert.equal(marketStructure.trendState, "LH_LL");
    assert.equal(marketStructure.direction, "bearish");
    assert.ok(marketStructure.score > 30);
  });

  test("detects range market", () => {
    const { marketStructure, diagnostics } = buildMarketStructure({
      candles: generateRange(120),
    });
    assert.equal(marketStructure.range.active, true);
    assert.equal(marketStructure.direction, "range");
    assert.ok(marketStructure.riskFlags.includes("range_market"));
    assert.ok(marketStructure.range.high !== null);
    assert.ok(marketStructure.range.low !== null);
    assert.ok(diagnostics.rangeReason.includes("range_active"));
  });

  test("detects BOS up with confirmation", () => {
    const { marketStructure, diagnostics } = buildMarketStructure({
      candles: generateBosUpTrend(),
    });
    assert.equal(marketStructure.bos.active, true);
    assert.equal(marketStructure.bos.direction, "up");
    assert.ok(marketStructure.bos.confirmed, "BOS should be confirmed");
    assert.ok(
      marketStructure.bos.breakDistanceAtr >= 0.3,
      `breakDistanceAtr=${marketStructure.bos.breakDistanceAtr}`
    );
    assert.equal(diagnostics.bodyRangeFilterApplied, false);
    assert.ok(
      diagnostics.barsSinceBos !== null && diagnostics.barsSinceBos >= 0,
      `barsSinceBos=${diagnostics.barsSinceBos}`
    );
  });

  test("BOS is not active when last close stays inside last swing range", () => {
    const candles = generateBullishTrend(12);
    const { marketStructure } = buildMarketStructure({ candles });
    const { swing, bos } = marketStructure;
    if (
      swing.lastSwingHigh !== null &&
      swing.lastSwingLow !== null &&
      candles[candles.length - 1].close > swing.lastSwingLow &&
      candles[candles.length - 1].close < swing.lastSwingHigh
    ) {
      assert.equal(bos.active, false);
    }
  });

  test("CHOCH up: prior LH_LL then close breaks earlier swing high", () => {
    const base = generateBearishTrend(10);
    const last = base[base.length - 1];
    const reversalClose = last.close + 50;
    base.push(
      candle(last.ts + 60_000, last.close, reversalClose, {
        high: reversalClose + 0.1,
        low: last.close - 0.1,
      })
    );
    const { marketStructure } = buildMarketStructure({ candles: base });
    assert.ok(
      marketStructure.choch.active || marketStructure.bos.direction === "up",
      `expected CHOCH up or BOS up, got bos=${marketStructure.bos.direction}, choch=${marketStructure.choch.active}`
    );
  });

  test("score is clamped to 0..100", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBullishTrend(12),
      htfAgreement: 1,
    });
    assert.ok(marketStructure.score >= 0 && marketStructure.score <= 100);
  });

  test("confidence is in 0..100 and independent from score", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBullishTrend(12),
    });
    assert.ok(
      marketStructure.confidence >= 0 && marketStructure.confidence <= 100,
      `confidence=${marketStructure.confidence}`
    );
    assert.equal(typeof marketStructure.confidence, "number");
  });

  test("quality scores in 0..1", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBullishTrend(12),
    });
    const { quality } = marketStructure;
    for (const [k, v] of Object.entries(quality)) {
      assert.ok(v >= 0 && v <= 1, `quality.${k}=${v} out of range`);
    }
  });

  test("overextended flag triggers on very high RSI in bullish trend", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBullishTrend(12),
      rsi: 85,
    });
    assert.equal(marketStructure.direction, "bullish");
    assert.ok(
      marketStructure.riskFlags.includes("overextended"),
      `flags=${marketStructure.riskFlags.join(",")}`
    );
  });

  test("near_support / near_resistance flags from optional inputs", () => {
    const candles = generateBullishTrend(12);
    const lastClose = candles[candles.length - 1].close;
    const { marketStructure: r1 } = buildMarketStructure({
      candles,
      nearestSupportPrice: lastClose - 0.01,
    });
    assert.ok(r1.riskFlags.includes("near_support"));
    const { marketStructure: r2 } = buildMarketStructure({
      candles,
      nearestResistancePrice: lastClose + 0.01,
    });
    assert.ok(r2.riskFlags.includes("near_resistance"));
  });

  test("htfAgreement bumps score", () => {
    const candles = generateBullishTrend(12);
    const { marketStructure: low } = buildMarketStructure({
      candles,
      htfAgreement: 0,
    });
    const { marketStructure: high } = buildMarketStructure({
      candles,
      htfAgreement: 1,
    });
    assert.ok(high.score >= low.score);
  });

  test("diagnostics: swingsDetected reflects pivots count", () => {
    const candles = generateBullishTrend(12);
    const { diagnostics } = buildMarketStructure({ candles });
    assert.ok(diagnostics.swingsDetected.highs > 3);
    assert.ok(diagnostics.swingsDetected.lows > 3);
    assert.equal(diagnostics.candleCount, candles.length);
    assert.equal(diagnostics.closedCandleCount, candles.length);
    assert.ok(diagnostics.atrUsed > 0);
  });

  test("diagnostics: rangeReason explains decision", () => {
    const { diagnostics } = buildMarketStructure({
      candles: generateBullishTrend(12),
    });
    assert.ok(
      diagnostics.rangeReason.includes("range_inactive") ||
        diagnostics.rangeReason.includes("range_active"),
      `unexpected rangeReason=${diagnostics.rangeReason}`
    );
  });

  // ---- New edge cases ----

  test("edge: many equal highs (flat ceiling) → no spurious BOS up", () => {
    const candles = generateEqualHighs(120);
    const { marketStructure } = buildMarketStructure({ candles });
    assert.notEqual(
      marketStructure.bos.direction,
      "up",
      "equal-highs ceiling must not trigger upside BOS"
    );
  });

  test("edge: many equal lows (flat floor) → no spurious BOS down", () => {
    const candles = generateEqualLows(120);
    const { marketStructure } = buildMarketStructure({ candles });
    assert.notEqual(
      marketStructure.bos.direction,
      "down",
      "equal-lows floor must not trigger downside BOS"
    );
  });

  test("edge: extreme low volatility classifies as range / compression", () => {
    const candles = generateLowVolatility(120);
    const { marketStructure, diagnostics } = buildMarketStructure({ candles });
    const okState =
      marketStructure.range.active ||
      marketStructure.trendState === "compression" ||
      marketStructure.direction === "range" ||
      marketStructure.direction === "transition";
    assert.ok(
      okState,
      `expected range/compression, got trend=${marketStructure.trendState}, dir=${marketStructure.direction}`
    );
    // ATR is tiny but builder must not crash.
    assert.ok(diagnostics.atrUsed >= 0);
  });

  test("edge: extreme upper wick with tiny body is NOT counted as BOS up", () => {
    const candles = generateExtremeWick();
    const { marketStructure, diagnostics } = buildMarketStructure({ candles });
    assert.equal(
      marketStructure.bos.active,
      false,
      `wick break must be filtered, got bos=${JSON.stringify(marketStructure.bos)}`
    );
    assert.equal(diagnostics.bodyRangeFilterApplied, true);
  });

  // ---- Snapshot fixtures: named scenarios with expected outputs ----

  test("fixture: BTC-style uptrend → bullish HH_HL", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBullishTrend(12),
    });
    assert.equal(marketStructure.direction, "bullish");
    assert.equal(marketStructure.trendState, "HH_HL");
    assert.ok(marketStructure.score > 30);
  });

  test("fixture: BTC-style range → direction=range, range.active=true", () => {
    const { marketStructure, diagnostics } = buildMarketStructure({
      candles: generateRange(120),
    });
    assert.equal(marketStructure.direction, "range");
    assert.equal(marketStructure.range.active, true);
    assert.ok(diagnostics.rangeReason.includes("range_active"));
  });

  test("fixture: single impulse breakout → confirmed BOS up", () => {
    const { marketStructure } = buildMarketStructure({
      candles: generateBosUpTrend(),
    });
    assert.equal(marketStructure.bos.active, true);
    assert.equal(marketStructure.bos.direction, "up");
    assert.equal(marketStructure.bos.confirmed, true);
  });

  test("fixture: fake reversal (long lower wick, tiny body) → no BOS down", () => {
    const { marketStructure, diagnostics } = buildMarketStructure({
      candles: generateFakeReversal(),
    });
    assert.equal(marketStructure.bos.active, false);
    assert.equal(diagnostics.bodyRangeFilterApplied, true);
    // structure should not be flipped to bearish by a single wick
    assert.notEqual(marketStructure.direction, "bearish");
  });
});
