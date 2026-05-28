import type { Candle, TimeframeCandles } from "../../types/candles.js";
import { filterClosedCandles } from "../../types/candles.js";
import type { ScoredZone } from "../../types/zones.js";
import { getLatestAtr } from "../../utils/atr.js";
import { latestEma, latestRsi } from "../../utils/indicators.js";
import { mergeOptions, round } from "../../utils/normalize.js";
import { buildLevels } from "../marketSnapshot/levelsBuilder.js";
import { extractNearestZones } from "../marketSnapshot/nearestZones.js";
import {
  buildMarketSnapshot,
  buildMarketStructureCached,
  type TimeframeMetrics,
} from "../marketSnapshot/snapshotBuilder.js";
import { buildEntryContext } from "../entryContext/entryContextBuilder.js";
import type { RiskFlag } from "../marketStructure/types.js";
import {
  detectZonesFromCache,
  MIN_CANDLES_FOR_ZONES,
} from "../zones/multiTimeframeZones.js";
import type {
  AgentContextOptions,
  AgentContextResult,
  AgentDirection,
  AgentRisk,
  AgentSummary,
  AgentTimeframeEntry,
  DataStatus,
} from "./types.js";
import { MISSING_DATA, TF_SETS } from "./types.js";

interface BuildInput {
  symbol: string;
  candlesByTf: Record<string, Candle[]>;
  currentPrice: number;
  monitoredTimeframes: string[];
  options: AgentContextOptions;
}

const HTF_PRIORITY = ["1d", "4h", "1h", "30m", "15m", "5m", "3m", "1m"];

function resolveTimeframes(
  tfSet: AgentContextOptions["tfSet"],
  monitored: string[]
): { selected: string[]; missing: string[] } {
  const requested = TF_SETS[tfSet ?? "default"];
  const selected = requested.filter((tf) => monitored.includes(tf));
  const missing = requested.filter((tf) => !monitored.includes(tf));
  return { selected, missing };
}

function pickHtfMetrics(
  perTf: Record<string, TimeframeMetrics>
): { tf: string; metrics: TimeframeMetrics } | null {
  for (const tf of HTF_PRIORITY) {
    if (perTf[tf]) return { tf, metrics: perTf[tf] };
  }
  return null;
}

function distanceFromPrice(mid: number | null | undefined, price: number): number {
  if (mid === null || mid === undefined) return Infinity;
  return Math.abs(mid - price);
}

function computeDirection(
  perTf: Record<string, TimeframeMetrics>,
  nearestSupportMid: number | null,
  nearestResistanceMid: number | null,
  currentPrice: number
): AgentDirection {
  const htf = pickHtfMetrics(perTf);
  if (!htf || !htf.metrics.marketStructure) return "neutral";

  const allDirs = Object.values(perTf)
    .map((m) => m.marketStructure?.direction)
    .filter((d): d is "bullish" | "bearish" | "range" | "transition" => !!d);

  if (allDirs.length === 0) return "neutral";

  const nonRange = allDirs.filter((d) => d !== "range" && d !== "transition");
  const hasBullish = nonRange.includes("bullish");
  const hasBearish = nonRange.includes("bearish");
  if (hasBullish && hasBearish) return "mixed";

  const onlyRange =
    allDirs.length > 0 && allDirs.every((d) => d === "range");
  if (onlyRange) return "neutral";

  const ema20 = htf.metrics.ema.ema20;
  const ema50 = htf.metrics.ema.ema50;
  const aboveEma =
    ema20 !== null && ema50 !== null && currentPrice > ema20 && currentPrice > ema50;
  const belowEma =
    ema20 !== null && ema50 !== null && currentPrice < ema20 && currentPrice < ema50;

  const supDist = distanceFromPrice(nearestSupportMid, currentPrice);
  const resDist = distanceFromPrice(nearestResistanceMid, currentPrice);

  if (htf.metrics.marketStructure.direction === "bullish" && aboveEma && supDist < resDist) {
    return "long";
  }
  if (htf.metrics.marketStructure.direction === "bearish" && belowEma && resDist < supDist) {
    return "short";
  }
  return "neutral";
}

function collectRiskFlags(perTf: Record<string, TimeframeMetrics>): RiskFlag[] {
  const set = new Set<RiskFlag>();
  for (const m of Object.values(perTf)) {
    for (const f of m.marketStructure?.riskFlags ?? []) set.add(f);
  }
  return [...set];
}

function computeConfidence(
  perTf: Record<string, TimeframeMetrics>,
  direction: AgentDirection,
  riskFlags: RiskFlag[],
  dataStatus: DataStatus
): number {
  const tfs = ["5m", "15m", "1h", "4h"];
  const values = tfs
    .map((tf) => perTf[tf]?.marketStructure?.confidence)
    .filter((v): v is number => typeof v === "number");
  if (values.length === 0) return 0;

  let score = values.reduce((a, b) => a + b, 0) / values.length;
  if (direction === "mixed") score -= 15;
  if (riskFlags.includes("range_market")) score -= 10;
  if (dataStatus === "partial") score -= 15;
  if (dataStatus === "insufficient") score -= 30;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function computeRisk(
  direction: AgentDirection,
  riskFlags: RiskFlag[],
  perTf: Record<string, TimeframeMetrics>
): AgentRisk {
  let warningPoints = 0;
  if (direction === "mixed") warningPoints += 2;
  if (riskFlags.includes("mixed_structure")) warningPoints += 1;
  if (riskFlags.includes("overextended")) warningPoints += 1;
  if (riskFlags.includes("weak_break")) warningPoints += 1;
  if (riskFlags.includes("late_entry")) warningPoints += 1;
  if (riskFlags.includes("range_market")) warningPoints += 1;

  if (direction === "long" && riskFlags.includes("near_resistance")) warningPoints += 2;
  if (direction === "short" && riskFlags.includes("near_support")) warningPoints += 2;

  // HTF / LTF disagreement
  const htf = pickHtfMetrics(perTf);
  if (htf) {
    const ltfDirs = Object.entries(perTf)
      .filter(([tf]) => tf !== htf.tf)
      .map(([, m]) => m.marketStructure?.direction);
    const htfDir = htf.metrics.marketStructure?.direction;
    if (
      htfDir &&
      ltfDirs.some((d) => d && d !== "transition" && d !== "range" && d !== htfDir)
    ) {
      warningPoints += 1;
    }
  }

  if (warningPoints >= 3) return "high";
  if (warningPoints >= 1) return "medium";
  return "low";
}

function emaPosition(price: number, ema20: number | null, ema50: number | null): string {
  if (ema20 === null || ema50 === null) return "EMA unavailable";
  if (price > ema20 && price > ema50) return "above EMA20/50";
  if (price < ema20 && price < ema50) return "below EMA20/50";
  return "at EMA20/50";
}

function computeMainReasons(
  perTf: Record<string, TimeframeMetrics>,
  nearestSupport: { mid: number; distanceAtr: number | null } | null,
  nearestResistance: { mid: number; distanceAtr: number | null } | null,
  currentPrice: number
): string[] {
  const reasons: string[] = [];
  const htf = pickHtfMetrics(perTf);
  if (htf?.metrics.marketStructure) {
    reasons.push(`${htf.tf} structure ${htf.metrics.marketStructure.direction}`);
  }

  const mid =
    perTf["15m"] ?? perTf["5m"] ?? perTf["1h"] ?? Object.values(perTf)[0];
  if (mid) {
    const midTf =
      Object.entries(perTf).find(([, m]) => m === mid)?.[0] ?? "mid";
    reasons.push(`${midTf} ${emaPosition(currentPrice, mid.ema.ema20, mid.ema.ema50)}`);
  }

  if (nearestSupport) {
    const atrInfo =
      nearestSupport.distanceAtr !== null
        ? `${nearestSupport.distanceAtr.toFixed(2)} ATR below`
        : "below price";
    reasons.push(`nearest support ${atrInfo}`);
  } else {
    reasons.push("no nearby support");
  }

  if (nearestResistance) {
    const atrInfo =
      nearestResistance.distanceAtr !== null
        ? `${nearestResistance.distanceAtr.toFixed(2)} ATR above`
        : "above price";
    reasons.push(`nearest resistance ${atrInfo}`);
  } else {
    reasons.push("no nearby resistance");
  }

  for (const [tf, m] of Object.entries(perTf)) {
    if (m.marketStructure?.direction === "transition") {
      reasons.push(`market is mixed on ${tf}`);
      break;
    }
  }

  return reasons.slice(0, 6);
}

function computeDataStatus(
  selected: string[],
  perTf: Record<string, TimeframeMetrics>
): { status: DataStatus; missingTfs: string[] } {
  const missingTfs = selected.filter((tf) => !perTf[tf]?.marketStructure);
  if (missingTfs.length === 0) return { status: "ok", missingTfs };
  if (missingTfs.length < selected.length) return { status: "partial", missingTfs };
  return { status: "insufficient", missingTfs };
}

function buildSummary(
  perTf: Record<string, TimeframeMetrics>,
  nearestSupport: { mid: number; distanceAtr: number | null } | null,
  nearestResistance: { mid: number; distanceAtr: number | null } | null,
  currentPrice: number,
  dataStatus: DataStatus
): AgentSummary {
  const direction = computeDirection(
    perTf,
    nearestSupport?.mid ?? null,
    nearestResistance?.mid ?? null,
    currentPrice
  );
  const riskFlags = collectRiskFlags(perTf);
  const confidence = computeConfidence(perTf, direction, riskFlags, dataStatus);
  const risk = computeRisk(direction, riskFlags, perTf);
  const mainReasons = computeMainReasons(
    perTf,
    nearestSupport,
    nearestResistance,
    currentPrice
  );

  return {
    direction,
    confidence,
    risk,
    mainReasons,
    riskFlags,
    missingData: [...MISSING_DATA],
  };
}

export function buildAgentContext(input: BuildInput): AgentContextResult {
  const { symbol, currentPrice, monitoredTimeframes, candlesByTf, options } = input;
  const recentTf = options.recentTf ?? "15m";
  const recentCount = options.recentCount ?? 30;
  const maxDistancePct = options.maxDistancePct ?? 15;
  const minStrength = options.minStrength ?? 0;
  const includeDiagnostics = options.includeDiagnostics ?? false;

  const { selected, missing } = resolveTimeframes(options.tfSet, monitoredTimeframes);

  const selectedCandlesByTf: Record<string, Candle[]> = {};
  for (const tf of selected) selectedCandlesByTf[tf] = candlesByTf[tf];

  const snapshot = buildMarketSnapshot(symbol, selectedCandlesByTf, currentPrice);

  // Optional diagnostics per TF (cached path keeps cost free within TTL).
  const multiTimeframeSnapshot: Record<string, AgentTimeframeEntry> = {};
  for (const tf of Object.keys(snapshot.perTimeframe)) {
    const entry: AgentTimeframeEntry = { ...snapshot.perTimeframe[tf] };
    if (includeDiagnostics) {
      const series = selectedCandlesByTf[tf];
      if (series && series.length >= 20) {
        const ema20 = latestEma(series, 20);
        const ema50 = latestEma(series, 50);
        const ema200 = latestEma(series, 200);
        const rsi = latestRsi(series, 14);
        const atr = series.length >= 15 ? getLatestAtr(series, 14) : null;
        const cached = buildMarketStructureCached(symbol, tf, series, {
          ema20,
          ema50,
          ema200,
          rsi,
          atr,
        });
        entry.diagnostics = cached.diagnostics;
      }
    }
    multiTimeframeSnapshot[tf] = entry;
  }

  // S/R: needs closed candles
  const closedByTf: TimeframeCandles = {};
  for (const tf of selected) {
    const closed = filterClosedCandles(selectedCandlesByTf[tf] ?? []);
    if (closed.length >= MIN_CANDLES_FOR_ZONES) closedByTf[tf] = closed;
  }

  let zones: ScoredZone[] = [];
  if (Object.keys(closedByTf).length > 0) {
    const detection = detectZonesFromCache(
      symbol,
      closedByTf,
      mergeOptions({ maxDistancePct }),
      currentPrice,
      Object.keys(closedByTf),
      50
    );
    zones = detection.zones;
  }

  const atrReference =
    selectedCandlesByTf["1h"] && selectedCandlesByTf["1h"].length >= 15
      ? round(getLatestAtr(selectedCandlesByTf["1h"], 14), 4)
      : selectedCandlesByTf["15m"] && selectedCandlesByTf["15m"].length >= 15
        ? round(getLatestAtr(selectedCandlesByTf["15m"], 14), 4)
        : null;

  const levels = buildLevels(symbol, zones, currentPrice, atrReference, minStrength);
  const nearest = extractNearestZones(zones, currentPrice, atrReference, 3);

  const recentCandles: Record<string, Candle[]> = {};
  const recentSeries =
    selectedCandlesByTf[recentTf] ?? candlesByTf[recentTf];
  if (recentSeries?.length) {
    recentCandles[recentTf] = recentSeries.slice(-Math.min(recentCount, 100));
  }

  const { status: dataStatus, missingTfs } = computeDataStatus(
    selected,
    multiTimeframeSnapshot
  );

  const warnings: string[] = [];
  for (const tf of missing) warnings.push(`timeframe_${tf}_not_monitored`);
  for (const tf of missingTfs) warnings.push(`timeframe_${tf}_insufficient_candles`);
  if (recentCandles[recentTf] === undefined) {
    warnings.push(`recent_candles_${recentTf}_unavailable`);
  }

  const nearestSupportInfo = nearest.support[0]
    ? { mid: nearest.support[0].mid, distanceAtr: nearest.support[0].distanceAtr ?? null }
    : null;
  const nearestResistanceInfo = nearest.resistance[0]
    ? { mid: nearest.resistance[0].mid, distanceAtr: nearest.resistance[0].distanceAtr ?? null }
    : null;

  const agentSummary = buildSummary(
    multiTimeframeSnapshot,
    nearestSupportInfo,
    nearestResistanceInfo,
    currentPrice,
    dataStatus
  );

  const entryContext = buildEntryContext({
    currentPrice,
    multiTimeframeSnapshot,
    nearest,
    levels,
    agentDirection: agentSummary.direction,
  });

  return {
    symbol,
    generatedAt: Date.now(),
    currentPrice: round(currentPrice, 6),
    meta: {
      source: "binance_futures",
      service: "market-data-service",
      purpose: "entrysniffer_ai_context",
      timeframes: selected,
      dataStatus,
      warnings,
    },
    marketData: {
      latestPrice: round(currentPrice, 6),
      dayRange: snapshot.dayRange,
    },
    multiTimeframeSnapshot,
    supportResistance: {
      nearest,
      levels,
    },
    recentCandles,
    agentSummary,
    entryContext,
  };
}
