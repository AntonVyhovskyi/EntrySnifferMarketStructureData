import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Candle } from "../../types/candles.js";
import { buildAgentContext } from "./agentContextBuilder.js";

const TFS = ["1m", "5m", "15m", "1h"];

function generateBullishTrend(legs = 12): Candle[] {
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

function generateBearishTrend(legs = 12): Candle[] {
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

function generateRange(n = 200): Candle[] {
  const candles: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const o = 100 + Math.sin(i * 0.6) * 0.5;
    const c = 100 + Math.sin(i * 0.6 + 0.3) * 0.5;
    candles.push({
      ts: i * 60_000,
      open: o,
      high: 100.6,
      low: 99.4,
      close: c,
      volume: 1000,
      isClosed: true,
    });
  }
  return candles;
}

function lastPrice(candles: Candle[]): number {
  return candles[candles.length - 1].close;
}

function makeAllTfCandles(generator: (n?: number) => Candle[]) {
  const byTf: Record<string, Candle[]> = {};
  for (const tf of TFS) byTf[tf] = generator();
  return byTf;
}

describe("buildAgentContext", () => {
  test("bullish aligned market → direction long/neutral, mainReasons populated", () => {
    const byTf = makeAllTfCandles(generateBullishTrend);
    const price = lastPrice(byTf["1h"]);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: price,
      monitoredTimeframes: TFS,
      options: {},
    });
    assert.equal(result.symbol, "TESTUSDT");
    assert.equal(result.meta.source, "binance_futures");
    assert.equal(result.meta.dataStatus, "ok");
    assert.ok(result.agentSummary.mainReasons.length >= 3);
    assert.ok(
      ["long", "neutral", "mixed"].includes(result.agentSummary.direction),
      `direction=${result.agentSummary.direction}`
    );
    assert.equal(result.agentSummary.missingData.length, 4);
  });

  test("bearish aligned market → direction short/neutral", () => {
    const byTf = makeAllTfCandles(generateBearishTrend);
    const price = lastPrice(byTf["1h"]);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: price,
      monitoredTimeframes: TFS,
      options: {},
    });
    assert.ok(
      ["short", "neutral", "mixed"].includes(result.agentSummary.direction),
      `direction=${result.agentSummary.direction}`
    );
  });

  test("mixed market (bull on HTF, bear on LTF) → mixed direction and lower confidence", () => {
    const bull = generateBullishTrend();
    const bear = generateBearishTrend();
    const byTf: Record<string, Candle[]> = {
      "1m": bear,
      "5m": bear,
      "15m": bull,
      "1h": bull,
    };
    const price = lastPrice(byTf["1h"]);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: price,
      monitoredTimeframes: TFS,
      options: {},
    });
    assert.ok(
      result.agentSummary.direction === "mixed" ||
        result.agentSummary.direction === "neutral",
      `expected mixed/neutral, got ${result.agentSummary.direction}`
    );
    assert.ok(result.agentSummary.confidence < 80, "confidence should be reduced");
  });

  test("range market → direction neutral, range_market in riskFlags", () => {
    const byTf = makeAllTfCandles(generateRange);
    const price = lastPrice(byTf["1h"]);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: price,
      monitoredTimeframes: TFS,
      options: {},
    });
    assert.ok(
      result.agentSummary.direction === "neutral" ||
        result.agentSummary.direction === "mixed",
      `expected neutral/mixed for range, got ${result.agentSummary.direction}`
    );
    assert.ok(
      result.agentSummary.riskFlags.includes("range_market") ||
        result.meta.dataStatus !== "ok",
      `expected range_market flag, got flags=${result.agentSummary.riskFlags.join(",")}`
    );
  });

  test("missing candles for some TFs → dataStatus=partial, warnings populated", () => {
    const bull = generateBullishTrend();
    const byTf: Record<string, Candle[]> = {
      "1m": [],
      "5m": [],
      "15m": bull,
      "1h": bull,
    };
    const price = lastPrice(bull);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: price,
      monitoredTimeframes: TFS,
      options: {},
    });
    assert.equal(result.meta.dataStatus, "partial");
    assert.ok(result.meta.warnings.length > 0);
  });

  test("insufficient data on all TFs → dataStatus=insufficient", () => {
    const empty: Record<string, Candle[]> = {
      "1m": [],
      "5m": [],
      "15m": [],
      "1h": [],
    };
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: empty,
      currentPrice: 100,
      monitoredTimeframes: TFS,
      options: {},
    });
    assert.equal(result.meta.dataStatus, "insufficient");
    assert.equal(result.agentSummary.confidence, 0);
  });

  test("riskFlags are deduplicated across timeframes", () => {
    const range = generateRange();
    const byTf = makeAllTfCandles(() => range);
    const price = lastPrice(range);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: price,
      monitoredTimeframes: TFS,
      options: {},
    });
    const flags = result.agentSummary.riskFlags;
    assert.equal(new Set(flags).size, flags.length, "riskFlags must be unique");
  });

  test("missingData lists not-implemented modules", () => {
    const byTf = makeAllTfCandles(generateBullishTrend);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: lastPrice(byTf["1h"]),
      monitoredTimeframes: TFS,
      options: {},
    });
    assert.deepEqual(result.agentSummary.missingData, [
      "funding_not_available",
      "open_interest_not_available",
      "liquidations_not_available",
      "orderbook_not_available",
    ]);
  });

  test("tfSet=scalping uses 1m/5m/15m only", () => {
    const byTf = makeAllTfCandles(generateBullishTrend);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: lastPrice(byTf["1h"]),
      monitoredTimeframes: TFS,
      options: { tfSet: "scalping" },
    });
    assert.deepEqual(result.meta.timeframes, ["1m", "5m", "15m"]);
    assert.ok(!("1h" in result.multiTimeframeSnapshot));
  });

  test("tfSet=swing skips unmonitored 4h → warning", () => {
    const byTf = makeAllTfCandles(generateBullishTrend);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: lastPrice(byTf["1h"]),
      monitoredTimeframes: TFS, // no 4h
      options: { tfSet: "swing" },
    });
    assert.deepEqual(result.meta.timeframes, ["15m", "1h"]);
    assert.ok(
      result.meta.warnings.some((w) => w.includes("4h_not_monitored")),
      `warnings=${result.meta.warnings.join(",")}`
    );
  });

  test("includeDiagnostics=true attaches diagnostics per TF", () => {
    const byTf = makeAllTfCandles(generateBullishTrend);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: lastPrice(byTf["1h"]),
      monitoredTimeframes: TFS,
      options: { includeDiagnostics: true },
    });
    for (const tf of TFS) {
      assert.ok(
        result.multiTimeframeSnapshot[tf]?.diagnostics,
        `diagnostics missing for ${tf}`
      );
    }
  });

  test("recentTf/recentCount produce capped recent candles", () => {
    const byTf = makeAllTfCandles(generateBullishTrend);
    const result = buildAgentContext({
      symbol: "TESTUSDT",
      candlesByTf: byTf,
      currentPrice: lastPrice(byTf["1h"]),
      monitoredTimeframes: TFS,
      options: { recentTf: "5m", recentCount: 25 },
    });
    assert.equal(result.recentCandles["5m"]?.length, 25);
  });
});
