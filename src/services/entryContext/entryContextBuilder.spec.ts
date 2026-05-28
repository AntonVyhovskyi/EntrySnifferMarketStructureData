import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { LevelsResult, LevelEntry } from "../marketSnapshot/levelsBuilder.js";
import type { NearestZone, NearestZones } from "../marketSnapshot/nearestZones.js";
import type { TimeframeMetrics } from "../marketSnapshot/snapshotBuilder.js";
import type { MarketStructure } from "../marketStructure/types.js";
import { buildEntryContext } from "./entryContextBuilder.js";

function ms(overrides: Partial<MarketStructure> = {}): MarketStructure {
  return {
    direction: "transition",
    score: 50,
    confidence: 50,
    trendState: "mixed",
    swing: {
      lastSwingHigh: 110,
      prevSwingHigh: 108,
      lastSwingLow: 90,
      prevSwingLow: 92,
      lastPivotTs: 1_700_000_000_000,
    },
    bos: {
      active: false,
      direction: "none",
      level: null,
      breakDistanceAtr: 0,
      confirmed: false,
    },
    choch: { active: false, direction: "none", level: null },
    range: {
      active: false,
      high: null,
      low: null,
      mid: null,
      positionPct: null,
    },
    quality: {
      cleanTrend: 0.5,
      impulseStrength: 0.5,
      pullbackHealth: 0.5,
      wickNoise: 0.3,
      structureFreshness: 0.5,
    },
    riskFlags: [],
    summary: "transition mixed (score 50)",
    ...overrides,
  };
}

function tfMetrics(overrides: Partial<TimeframeMetrics> = {}): TimeframeMetrics {
  return {
    trend: "sideways",
    atr: { value: 1.0, pct: 1.0 },
    rsi: 50,
    ema: { ema20: 100, ema50: 100, ema200: 100, alignment: "sideways" },
    structure: "HH-HL",
    marketStructure: ms(),
    lastClose: 100,
    changePct: 0,
    ...overrides,
  };
}

function level(
  type: "support" | "resistance",
  mid: number,
  opts: Partial<LevelEntry> = {}
): LevelEntry {
  const width = opts.max && opts.min ? opts.max - opts.min : 0.4;
  return {
    id: `${type}_${mid}`,
    type,
    timeframe: opts.timeframe ?? "1h",
    mid,
    min: opts.min ?? mid - width / 2,
    max: opts.max ?? mid + width / 2,
    distancePct: opts.distancePct ?? Math.abs(mid - 100),
    distanceAtr: opts.distanceAtr ?? Math.abs(mid - 100),
    strength: opts.strength ?? 0.5,
    touches: opts.touches ?? 3,
    lastTouchTs: opts.lastTouchTs ?? 1_700_000_000_000,
    reason: opts.reason ?? "test",
  };
}

function nearestZone(
  type: "support" | "resistance",
  mid: number,
  opts: Partial<NearestZone> = {}
): NearestZone {
  const width = opts.max && opts.min ? opts.max - opts.min : 0.4;
  return {
    id: opts.id ?? `${type}_${mid}`,
    type,
    timeframe: opts.timeframe ?? "1h",
    mid,
    min: opts.min ?? mid - width / 2,
    max: opts.max ?? mid + width / 2,
    distancePct: opts.distancePct ?? Math.abs(mid - 100),
    distanceAtr: opts.distanceAtr ?? Math.abs(mid - 100),
    strength: opts.strength ?? 0.5,
    touches: opts.touches ?? 3,
  };
}

function buildLevels(
  supports: LevelEntry[],
  resistances: LevelEntry[]
): LevelsResult {
  const strongestSupport =
    supports.length > 0
      ? [...supports].sort((a, b) => b.strength - a.strength)[0]
      : null;
  const strongestResistance =
    resistances.length > 0
      ? [...resistances].sort((a, b) => b.strength - a.strength)[0]
      : null;
  return {
    symbol: "TEST",
    currentPrice: 100,
    atrReference: 1.0,
    support: supports,
    resistance: resistances,
    summary: {
      totalSupport: supports.length,
      totalResistance: resistances.length,
      nearestSupport: supports[0] ?? null,
      nearestResistance: resistances[0] ?? null,
      strongestSupport,
      strongestResistance,
    },
  };
}

function nearest(s: NearestZone[], r: NearestZone[]): NearestZones {
  return { support: s, resistance: r };
}

describe("buildEntryContext", () => {
  test("bullish trend → phase=trend, direction=long, quality reflects MS score", () => {
    const result = buildEntryContext({
      currentPrice: 102,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          ema: { ema20: 100, ema50: 99, ema200: 95, alignment: "bullish" },
          marketStructure: ms({
            direction: "bullish",
            trendState: "HH_HL",
            score: 72,
            swing: {
              lastSwingHigh: 110,
              prevSwingHigh: 108,
              lastSwingLow: 95,
              prevSwingLow: 92,
              lastPivotTs: 1_700_000_000_000,
            },
          }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 98, { distanceAtr: 0.3 })],
        [nearestZone("resistance", 105, { distanceAtr: 0.5 })]
      ),
      levels: buildLevels(
        [level("support", 98, { strength: 0.6, distanceAtr: 0.3 })],
        [level("resistance", 105, { strength: 0.6, distanceAtr: 0.5 })]
      ),
      agentDirection: "long",
    });
    assert.equal(result.marketState.phase, "trend");
    assert.equal(result.marketState.direction, "long");
    assert.equal(result.marketState.quality, 72);
  });

  test("bearish trend → phase=trend, direction=short", () => {
    const result = buildEntryContext({
      currentPrice: 98,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          ema: { ema20: 100, ema50: 101, ema200: 105, alignment: "bearish" },
          marketStructure: ms({
            direction: "bearish",
            trendState: "LH_LL",
            score: 70,
          }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 92, { distanceAtr: 0.6 })],
        [nearestZone("resistance", 102, { distanceAtr: 0.4 })]
      ),
      levels: buildLevels(
        [level("support", 92, { distanceAtr: 0.6 })],
        [level("resistance", 102, { distanceAtr: 0.4 })]
      ),
      agentDirection: "short",
    });
    assert.equal(result.marketState.phase, "trend");
    assert.equal(result.marketState.direction, "short");
    assert.ok(result.entryConditions.short.length >= 3);
  });

  test("range market → phase=range", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          marketStructure: ms({
            direction: "range",
            range: {
              active: true,
              high: 105,
              low: 95,
              mid: 100,
              positionPct: 50,
            },
          }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 96)],
        [nearestZone("resistance", 104)]
      ),
      levels: buildLevels(
        [level("support", 96)],
        [level("resistance", 104)]
      ),
      agentDirection: "neutral",
    });
    assert.equal(result.marketState.phase, "range");
    assert.ok(
      result.entryConditions.long.some((c) => c.toLowerCase().includes("range")),
      result.entryConditions.long.join(",")
    );
  });

  test("compression trendState → phase=compression", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          marketStructure: ms({ trendState: "compression" }),
        }),
      },
      nearest: nearest([], []),
      levels: buildLevels([], []),
      agentDirection: "neutral",
    });
    assert.equal(result.marketState.phase, "compression");
  });

  test("confirmed BOS → phase=breakout", () => {
    const result = buildEntryContext({
      currentPrice: 105,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          marketStructure: ms({
            direction: "bullish",
            trendState: "HH_HL",
            bos: {
              active: true,
              direction: "up",
              level: 104,
              breakDistanceAtr: 1.0,
              confirmed: true,
            },
          }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 102, { distanceAtr: 0.3 })],
        [nearestZone("resistance", 110, { distanceAtr: 0.5 })]
      ),
      levels: buildLevels(
        [level("support", 102)],
        [level("resistance", 110)]
      ),
      agentDirection: "long",
    });
    assert.equal(result.marketState.phase, "breakout");
  });

  test("pullback: bullish HTF but price below EMA20 → phase=pullback", () => {
    const result = buildEntryContext({
      currentPrice: 98,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          ema: { ema20: 100, ema50: 99, ema200: 95, alignment: "bullish" },
          marketStructure: ms({
            direction: "bullish",
            trendState: "HH_HL",
          }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 97)],
        [nearestZone("resistance", 102)]
      ),
      levels: buildLevels(
        [level("support", 97)],
        [level("resistance", 102)]
      ),
      agentDirection: "long",
    });
    assert.equal(result.marketState.phase, "pullback");
  });

  test("price inside nearest support → zoneContext.isInsideSupport=true", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          marketStructure: ms({ direction: "bullish", trendState: "HH_HL" }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 100, { min: 99.5, max: 100.5 })],
        [nearestZone("resistance", 105)]
      ),
      levels: buildLevels(
        [level("support", 100, { min: 99.5, max: 100.5 })],
        [level("resistance", 105)]
      ),
      agentDirection: "long",
    });
    assert.equal(result.zoneContext.isInsideSupport, true);
    assert.equal(result.zoneContext.isInsideResistance, false);
  });

  test("zoneCompression true when support+resistance distance < 1 ATR", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics(),
      },
      nearest: nearest(
        [nearestZone("support", 99.7, { distanceAtr: 0.3 })],
        [nearestZone("resistance", 100.3, { distanceAtr: 0.3 })]
      ),
      levels: buildLevels(
        [level("support", 99.7, { distanceAtr: 0.3 })],
        [level("resistance", 100.3, { distanceAtr: 0.3 })]
      ),
      agentDirection: "neutral",
    });
    assert.equal(result.zoneContext.zoneCompression, true);
  });

  test("invalidation reuses swing data: long=lastSwingLow, short=lastSwingHigh", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          marketStructure: ms({
            direction: "bullish",
            trendState: "HH_HL",
            swing: {
              lastSwingHigh: 110,
              prevSwingHigh: 107,
              lastSwingLow: 90,
              prevSwingLow: 88,
              lastPivotTs: 1_700_000_000_000,
            },
          }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 92)],
        [nearestZone("resistance", 105)]
      ),
      levels: buildLevels(
        [level("support", 92)],
        [level("resistance", 105)]
      ),
      agentDirection: "long",
    });
    assert.equal(result.structureLevels.longInvalidation, 90);
    assert.equal(result.structureLevels.shortInvalidation, 110);
    assert.equal(result.structureLevels.bullishBreakLevel, 110);
    assert.equal(result.structureLevels.bearishBreakLevel, 90);
  });

  test("targets for long use resistance zones, supports for short", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          marketStructure: ms({ direction: "bullish", trendState: "HH_HL" }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 97)],
        [
          nearestZone("resistance", 103, { strength: 0.4 }),
          nearestZone("resistance", 107, { strength: 0.7 }),
        ]
      ),
      levels: buildLevels(
        [level("support", 97)],
        [
          level("resistance", 103, { strength: 0.4 }),
          level("resistance", 107, { strength: 0.7 }),
        ]
      ),
      agentDirection: "long",
    });
    assert.ok(result.targetCandidates.tp1);
    assert.equal(result.targetCandidates.tp1?.type, "resistance");
    assert.ok(result.targetCandidates.tp2);
    assert.equal(result.targetCandidates.tp2?.type, "resistance");
    assert.equal(result.targetCandidates.tp3?.mid, 107);
  });

  test("riskReward = distanceToTarget / distanceToInvalidation", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          atr: { value: 1.0, pct: 1.0 },
          ema: { ema20: 99, ema50: 98, ema200: 95, alignment: "bullish" },
          marketStructure: ms({
            direction: "bullish",
            trendState: "HH_HL",
            swing: {
              lastSwingHigh: 110,
              prevSwingHigh: 107,
              lastSwingLow: 98, // long invalidation
              prevSwingLow: 95,
              lastPivotTs: 1_700_000_000_000,
            },
          }),
        }),
      },
      nearest: nearest(
        [nearestZone("support", 98)],
        [nearestZone("resistance", 104, { distanceAtr: 4 })]
      ),
      levels: buildLevels(
        [level("support", 98)],
        [level("resistance", 104, { distanceAtr: 4 })]
      ),
      agentDirection: "long",
    });
    // invalidation 98, currentPrice 100 → distance 2 ATR
    // target 104, currentPrice 100 → distance 4 ATR
    // RR = 4 / 2 = 2
    assert.equal(result.riskModel.distanceToInvalidationAtr, 2);
    assert.equal(result.riskModel.distanceToTargetAtr, 4);
    assert.equal(result.riskModel.estimatedRiskReward, 2);
  });

  test("volatilityRisk classification by ATR%", () => {
    const low = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: { "1h": tfMetrics({ atr: { value: 0.3, pct: 0.3 } }) },
      nearest: nearest([], []),
      levels: buildLevels([], []),
      agentDirection: "neutral",
    });
    const med = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: { "1h": tfMetrics({ atr: { value: 1.0, pct: 1.0 } }) },
      nearest: nearest([], []),
      levels: buildLevels([], []),
      agentDirection: "neutral",
    });
    const high = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: { "1h": tfMetrics({ atr: { value: 2.0, pct: 2.0 } }) },
      nearest: nearest([], []),
      levels: buildLevels([], []),
      agentDirection: "neutral",
    });
    assert.equal(low.riskModel.volatilityRisk, "low");
    assert.equal(med.riskModel.volatilityRisk, "medium");
    assert.equal(high.riskModel.volatilityRisk, "high");
  });

  test("retestAreas: bullish dir builds longRetestZone, bearish builds shortRetestZone", () => {
    const bull = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          ema: { ema20: 100, ema50: 99, ema200: 95, alignment: "bullish" },
          marketStructure: ms({ direction: "bullish", trendState: "HH_HL" }),
        }),
      },
      nearest: nearest([nearestZone("support", 97)], [nearestZone("resistance", 105)]),
      levels: buildLevels([level("support", 97)], [level("resistance", 105)]),
      agentDirection: "long",
    });
    assert.ok(bull.retestAreas.longRetestZone);
    assert.equal(bull.retestAreas.shortRetestZone, null);

    const bear = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          ema: { ema20: 100, ema50: 101, ema200: 105, alignment: "bearish" },
          marketStructure: ms({ direction: "bearish", trendState: "LH_LL" }),
        }),
      },
      nearest: nearest([nearestZone("support", 97)], [nearestZone("resistance", 103)]),
      levels: buildLevels([level("support", 97)], [level("resistance", 103)]),
      agentDirection: "short",
    });
    assert.ok(bear.retestAreas.shortRetestZone);
    assert.equal(bear.retestAreas.longRetestZone, null);
  });

  test("entryConditions are text strings only (no orders / no signals)", () => {
    const result = buildEntryContext({
      currentPrice: 100,
      multiTimeframeSnapshot: {
        "1h": tfMetrics({
          marketStructure: ms({ direction: "bullish", trendState: "HH_HL" }),
        }),
        "15m": tfMetrics({
          marketStructure: ms({ direction: "bullish", trendState: "HH_HL" }),
        }),
        "1m": tfMetrics({
          marketStructure: ms({ direction: "bullish", trendState: "HH_HL" }),
        }),
      },
      nearest: nearest([nearestZone("support", 97)], [nearestZone("resistance", 105)]),
      levels: buildLevels([level("support", 97)], [level("resistance", 105)]),
      agentDirection: "long",
    });
    for (const c of [...result.entryConditions.long, ...result.entryConditions.short]) {
      assert.equal(typeof c, "string");
      assert.match(c, /[a-z]/i, `condition is empty: "${c}"`);
      assert.doesNotMatch(c, /\b(BUY|SELL|EXECUTE|MARKET ORDER)\b/i);
    }
    assert.ok(result.entryConditions.long.length >= 3);
    assert.ok(result.entryConditions.short.length >= 3);
  });
});
