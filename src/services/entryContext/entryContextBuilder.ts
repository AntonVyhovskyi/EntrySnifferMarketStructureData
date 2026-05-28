import { round } from "../../utils/normalize.js";
import type { LevelEntry, LevelsResult } from "../marketSnapshot/levelsBuilder.js";
import type { NearestZone, NearestZones } from "../marketSnapshot/nearestZones.js";
import type { TimeframeMetrics } from "../marketSnapshot/snapshotBuilder.js";
import type {
  BuildEntryContextInput,
  EntryConditions,
  EntryContext,
  EntryDirection,
  MarketPhase,
  MarketState,
  RetestAreas,
  RetestZone,
  RiskModel,
  StructureLevels,
  TargetCandidates,
  VolatilityRisk,
  ZoneContext,
} from "./types.js";

const HTF_PRIORITY = ["1d", "4h", "1h", "30m", "15m", "5m", "3m", "1m"];
const MID_PRIORITY = ["15m", "5m", "30m", "1h", "1m"];

function pickHtf(
  perTf: Record<string, TimeframeMetrics>
): { tf: string; metrics: TimeframeMetrics } | null {
  for (const tf of HTF_PRIORITY) {
    if (perTf[tf]) return { tf, metrics: perTf[tf] };
  }
  return null;
}

function pickMid(
  perTf: Record<string, TimeframeMetrics>
): { tf: string; metrics: TimeframeMetrics } | null {
  for (const tf of MID_PRIORITY) {
    if (perTf[tf]) return { tf, metrics: perTf[tf] };
  }
  return null;
}

function pickLtf(
  perTf: Record<string, TimeframeMetrics>
): { tf: string; metrics: TimeframeMetrics } | null {
  for (let i = HTF_PRIORITY.length - 1; i >= 0; i--) {
    const tf = HTF_PRIORITY[i];
    if (perTf[tf]) return { tf, metrics: perTf[tf] };
  }
  return null;
}

function mapAgentDirection(
  d: BuildEntryContextInput["agentDirection"]
): EntryDirection {
  if (d === "long" || d === "short") return d;
  return "neutral";
}

function computePhase(
  htfMetrics: TimeframeMetrics | null,
  perTf: Record<string, TimeframeMetrics>,
  agentDir: EntryDirection,
  currentPrice: number
): MarketPhase {
  const ms = htfMetrics?.marketStructure;
  if (!ms) return "transition";

  if (ms.range.active) return "range";
  if (ms.trendState === "compression") return "compression";
  if (ms.bos.active && ms.bos.confirmed) return "breakout";

  const trendIntact = ms.trendState === "HH_HL" || ms.trendState === "LH_LL";
  if (trendIntact) {
    const ema20 = htfMetrics?.ema.ema20 ?? null;
    if (ema20 !== null) {
      const bullTrendButPriceBelow =
        ms.trendState === "HH_HL" && currentPrice < ema20;
      const bearTrendButPriceAbove =
        ms.trendState === "LH_LL" && currentPrice > ema20;
      if (bullTrendButPriceBelow || bearTrendButPriceAbove) return "pullback";
    }
    return "trend";
  }

  // Heuristic catch: agent says clear direction but HTF mixed → still
  // transition (matches current convention).
  if (agentDir === "neutral" && Object.keys(perTf).length === 0) {
    return "transition";
  }
  return "transition";
}

function buildMarketState(
  htfMetrics: TimeframeMetrics | null,
  perTf: Record<string, TimeframeMetrics>,
  agentDir: EntryDirection,
  currentPrice: number
): MarketState {
  return {
    phase: computePhase(htfMetrics, perTf, agentDir, currentPrice),
    direction: agentDir,
    quality: htfMetrics?.marketStructure?.score ?? 0,
  };
}

function isInside(
  zone: { min: number; max: number } | null | undefined,
  price: number
): boolean {
  if (!zone) return false;
  return price >= zone.min && price <= zone.max;
}

function buildZoneContext(
  currentPrice: number,
  nearest: NearestZones,
  levels: LevelsResult
): ZoneContext {
  const nearestSupport = nearest.support[0] ?? null;
  const nearestResistance = nearest.resistance[0] ?? null;

  const nearestStrongSupport = levels.summary.strongestSupport ?? null;
  const nearestStrongResistance = levels.summary.strongestResistance ?? null;

  const supportDistanceAtr =
    nearestStrongSupport?.distanceAtr ?? nearestSupport?.distanceAtr ?? null;
  const resistanceDistanceAtr =
    nearestStrongResistance?.distanceAtr ?? nearestResistance?.distanceAtr ?? null;

  const zoneCompression =
    supportDistanceAtr !== null &&
    resistanceDistanceAtr !== null &&
    supportDistanceAtr + resistanceDistanceAtr < 1;

  return {
    isInsideSupport: isInside(nearestSupport, currentPrice),
    isInsideResistance: isInside(nearestResistance, currentPrice),
    nearestStrongSupport,
    nearestStrongResistance,
    supportDistanceAtr,
    resistanceDistanceAtr,
    zoneCompression,
  };
}

function buildStructureLevels(
  htfMetrics: TimeframeMetrics | null
): StructureLevels {
  const ms = htfMetrics?.marketStructure;
  const empty: StructureLevels = {
    bullishBreakLevel: null,
    bearishBreakLevel: null,
    longInvalidation: null,
    shortInvalidation: null,
    lastSwingHigh: null,
    lastSwingLow: null,
    prevSwingHigh: null,
    prevSwingLow: null,
  };
  if (!ms) return empty;
  const sw = ms.swing;
  return {
    bullishBreakLevel: sw.lastSwingHigh,
    bearishBreakLevel: sw.lastSwingLow,
    longInvalidation: sw.lastSwingLow,
    shortInvalidation: sw.lastSwingHigh,
    lastSwingHigh: sw.lastSwingHigh,
    lastSwingLow: sw.lastSwingLow,
    prevSwingHigh: sw.prevSwingHigh,
    prevSwingLow: sw.prevSwingLow,
  };
}

function makeRetestZone(
  ema20: number | null,
  zoneMid: number | null,
  atrWidth: number
): RetestZone | null {
  if (ema20 === null || zoneMid === null) return null;
  const low = Math.min(ema20, zoneMid);
  const high = Math.max(ema20, zoneMid);
  // Pad the band to at least atrWidth if EMA and zone are very close.
  if (high - low < atrWidth) {
    const mid = (high + low) / 2;
    return {
      low: round(mid - atrWidth / 2, 6),
      high: round(mid + atrWidth / 2, 6),
      mid: round(mid, 6),
    };
  }
  return {
    low: round(low, 6),
    high: round(high, 6),
    mid: round((low + high) / 2, 6),
  };
}

function buildRetestAreas(
  htfMetrics: TimeframeMetrics | null,
  zoneCtx: ZoneContext,
  agentDir: EntryDirection
): RetestAreas {
  const atrValue = htfMetrics?.atr.value ?? 0;
  const atrWidth = round(0.5 * atrValue, 6);

  const ema20 = htfMetrics?.ema.ema20 ?? null;

  let longRetestZone: RetestZone | null = null;
  let shortRetestZone: RetestZone | null = null;

  if (agentDir === "long" || agentDir === "neutral") {
    const sup = zoneCtx.nearestStrongSupport;
    longRetestZone = makeRetestZone(ema20, sup?.mid ?? null, atrWidth);
  }
  if (agentDir === "short" || agentDir === "neutral") {
    const res = zoneCtx.nearestStrongResistance;
    shortRetestZone = makeRetestZone(ema20, res?.mid ?? null, atrWidth);
  }

  return { longRetestZone, shortRetestZone, atrWidth };
}

function buildEntryConditions(
  htfMetrics: TimeframeMetrics | null,
  midTf: string | null,
  ltfTf: string | null,
  zoneCtx: ZoneContext,
  phase: MarketPhase
): EntryConditions {
  const long: string[] = [];
  const short: string[] = [];

  const midLabel = midTf ?? "lower TF";
  const ltfLabel = ltfTf ?? "1m";
  const htfDir = htfMetrics?.marketStructure?.direction ?? null;

  // Direction-agnostic context conditions
  const sharedTail = ["riskReward >= 2"];

  // Long conditions
  if (htfDir === "bullish") {
    long.push(`${midLabel} closes above EMA20`);
    if (zoneCtx.isInsideSupport || (zoneCtx.supportDistanceAtr ?? 99) < 0.5) {
      long.push("price holds nearest support");
    } else {
      long.push("price pulls back to support");
    }
    long.push(`${ltfLabel} bullish BOS`);
  } else if (phase === "range" || phase === "compression") {
    long.push("price retests range low");
    long.push(`${ltfLabel} bullish BOS off range low`);
  } else if (phase === "breakout" && htfMetrics?.marketStructure?.bos.direction === "up") {
    long.push("price retests breakout level");
    long.push(`${midLabel} holds above broken structure`);
  } else {
    long.push(`HTF flips bullish (HH_HL on ${midLabel} or higher)`);
    long.push(`${midLabel} reclaims EMA20`);
    long.push(`${ltfLabel} bullish BOS`);
  }
  long.push(...sharedTail);

  // Short conditions
  if (htfDir === "bearish") {
    short.push(`${midLabel} rejects EMA20`);
    if (zoneCtx.isInsideResistance || (zoneCtx.resistanceDistanceAtr ?? 99) < 0.5) {
      short.push("price rejects nearest resistance");
    } else {
      short.push("price rallies into resistance");
    }
    short.push(`${ltfLabel} bearish BOS`);
  } else if (phase === "range" || phase === "compression") {
    short.push("price retests range high");
    short.push(`${ltfLabel} bearish BOS off range high`);
  } else if (phase === "breakout" && htfMetrics?.marketStructure?.bos.direction === "down") {
    short.push("price retests breakdown level");
    short.push(`${midLabel} stays below broken structure`);
  } else {
    short.push(`HTF flips bearish (LH_LL on ${midLabel} or higher)`);
    short.push(`${midLabel} loses EMA20`);
    short.push(`${ltfLabel} bearish BOS`);
  }
  short.push(...sharedTail);

  return { long, short };
}

function buildTargets(
  direction: EntryDirection,
  nearest: NearestZones,
  levels: LevelsResult
): TargetCandidates {
  const resistance = levels.resistance;
  const support = levels.support;
  const strongestRes = levels.summary.strongestResistance;
  const strongestSup = levels.summary.strongestSupport;

  if (direction === "long") {
    const tp1 = nearest.resistance[0] ?? resistance[0] ?? null;
    const tp2 = resistance[1] ?? nearest.resistance[1] ?? null;
    const tp3 = strongestRes ?? null;
    return {
      tp1,
      tp2,
      tp3,
      resistanceTargets: resistance,
      supportTargets: support,
    };
  }
  if (direction === "short") {
    const tp1 = nearest.support[0] ?? support[0] ?? null;
    const tp2 = support[1] ?? nearest.support[1] ?? null;
    const tp3 = strongestSup ?? null;
    return {
      tp1,
      tp2,
      tp3,
      resistanceTargets: resistance,
      supportTargets: support,
    };
  }
  return {
    tp1: null,
    tp2: null,
    tp3: null,
    resistanceTargets: resistance,
    supportTargets: support,
  };
}

function classifyVolatility(atrPct: number | null | undefined): VolatilityRisk {
  if (atrPct === null || atrPct === undefined) return "medium";
  if (atrPct < 0.5) return "low";
  if (atrPct > 1.5) return "high";
  return "medium";
}

function distanceAtrFromPrice(
  level: number | null,
  price: number,
  atr: number | null
): number | null {
  if (level === null || atr === null || atr <= 0) return null;
  return round(Math.abs(level - price) / atr, 3);
}

function buildRiskModel(
  htfMetrics: TimeframeMetrics | null,
  direction: EntryDirection,
  currentPrice: number,
  structure: StructureLevels,
  targets: TargetCandidates
): RiskModel {
  const atr = htfMetrics?.atr.value ?? null;
  const atrPct = htfMetrics?.atr.pct ?? null;
  const volatilityRisk = classifyVolatility(atrPct);

  const invalidation =
    direction === "long"
      ? structure.longInvalidation
      : direction === "short"
        ? structure.shortInvalidation
        : null;

  const tp1Mid =
    targets.tp1 && "mid" in targets.tp1 ? targets.tp1.mid : null;

  const distanceToInvalidationAtr = distanceAtrFromPrice(
    invalidation,
    currentPrice,
    atr
  );
  const distanceToTargetAtr = distanceAtrFromPrice(tp1Mid, currentPrice, atr);

  let estimatedRiskReward: number | null = null;
  if (
    distanceToInvalidationAtr !== null &&
    distanceToTargetAtr !== null &&
    distanceToInvalidationAtr > 0
  ) {
    estimatedRiskReward = round(
      distanceToTargetAtr / distanceToInvalidationAtr,
      3
    );
  }

  return {
    estimatedRiskReward,
    volatilityRisk,
    distanceToInvalidationAtr,
    distanceToTargetAtr,
  };
}

export function buildEntryContext(input: BuildEntryContextInput): EntryContext {
  const { currentPrice, multiTimeframeSnapshot, nearest, levels, agentDirection } =
    input;
  const direction = mapAgentDirection(agentDirection);
  const htf = pickHtf(multiTimeframeSnapshot);
  const mid = pickMid(multiTimeframeSnapshot);
  const ltf = pickLtf(multiTimeframeSnapshot);

  const marketState = buildMarketState(
    htf?.metrics ?? null,
    multiTimeframeSnapshot,
    direction,
    currentPrice
  );

  const zoneContext = buildZoneContext(currentPrice, nearest, levels);
  const structureLevels = buildStructureLevels(htf?.metrics ?? null);
  const retestAreas = buildRetestAreas(
    htf?.metrics ?? null,
    zoneContext,
    direction
  );
  const entryConditions = buildEntryConditions(
    htf?.metrics ?? null,
    mid?.tf ?? null,
    ltf?.tf ?? null,
    zoneContext,
    marketState.phase
  );
  const targetCandidates = buildTargets(direction, nearest, levels);
  const riskModel = buildRiskModel(
    htf?.metrics ?? null,
    direction,
    currentPrice,
    structureLevels,
    targetCandidates
  );

  return {
    marketState,
    zoneContext,
    structureLevels,
    retestAreas,
    entryConditions,
    targetCandidates,
    riskModel,
  };
}

// Re-exports used by agentContext typing
export type { NearestZone, LevelEntry, NearestZones, LevelsResult };
