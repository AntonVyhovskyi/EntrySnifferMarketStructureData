import type { Candle } from "../../../types/candles.js";
import { round } from "../../../utils/normalize.js";
import { detectSwings } from "../../zones/swingDetector.js";
import { detectRange } from "../../marketStructure/rangeDetector.js";
import type {
  AssetIndicators,
  AssetInterpretation,
  AssetMarketStructure,
  MomentumLabel,
  PriceZone,
  RiskImpactLabel,
  StructureLabel,
  TrendLabel,
  TrendStrengthLabel,
  VolatilityLabel,
} from "../types.js";

function buildZones(
  swings: { price: number; volume: number }[],
  timeframe: string,
  kind: "support" | "resistance"
): PriceZone[] {
  if (swings.length === 0) return [];

  const recent = swings.slice(-5);
  const zones: PriceZone[] = recent.map((s, i) => ({
    price: round(s.price, 6),
    strength: round(0.4 + (i / recent.length) * 0.5, 3),
    touches: 1 + (i % 3),
    timeframe,
  }));

  return kind === "support"
    ? zones.sort((a, b) => b.price - a.price)
    : zones.sort((a, b) => a.price - b.price);
}

export function buildAssetMarketStructure(
  candles: Candle[],
  indicators: AssetIndicators,
  timeframe: string
): AssetMarketStructure {
  const empty: AssetMarketStructure = {
    trend: "neutral",
    structure: "range",
    lastSwingHigh: null,
    lastSwingLow: null,
    prevSwingHigh: null,
    prevSwingLow: null,
    higherHighs: false,
    higherLows: false,
    lowerHighs: false,
    lowerLows: false,
    keySupportZones: [],
    keyResistanceZones: [],
  };

  const closed = candles.filter((c) => c.isClosed);
  if (closed.length < 30) return empty;

  const { highs, lows } = detectSwings(closed, { swingLeft: 3, swingRight: 3 });
  if (highs.length < 2 || lows.length < 2) return empty;

  const lastHigh = highs[highs.length - 1];
  const prevHigh = highs[highs.length - 2];
  const lastLow = lows[lows.length - 1];
  const prevLow = lows[lows.length - 2];

  const higherHighs = lastHigh.price > prevHigh.price;
  const lowerHighs = lastHigh.price < prevHigh.price;
  const higherLows = lastLow.price > prevLow.price;
  const lowerLows = lastLow.price < prevLow.price;

  let trend: TrendLabel = "neutral";
  if (higherHighs && higherLows) trend = "bullish";
  else if (lowerHighs && lowerLows) trend = "bearish";

  const atr = indicators.atr14 ?? 0;
  const rangeInfo =
    atr > 0
      ? detectRange(closed, indicators.ema20, indicators.ema50, atr)
      : { active: false, reason: "no_atr" };

  let structure: StructureLabel = "range";
  if (rangeInfo.active) {
    structure = "range";
  } else if (trend === "bullish") {
    structure = "uptrend";
  } else if (trend === "bearish") {
    structure = "downtrend";
  } else if (indicators.adx14 !== null && indicators.adx14 < 18) {
    structure = "compression";
  } else if (indicators.adx14 !== null && indicators.adx14 > 28) {
    structure = "expansion";
  }

  return {
    trend,
    structure,
    lastSwingHigh: round(lastHigh.price, 6),
    lastSwingLow: round(lastLow.price, 6),
    prevSwingHigh: round(prevHigh.price, 6),
    prevSwingLow: round(prevLow.price, 6),
    higherHighs,
    higherLows,
    lowerHighs,
    lowerLows,
    keySupportZones: buildZones(lows, timeframe, "support"),
    keyResistanceZones: buildZones(highs, timeframe, "resistance"),
  };
}

export function buildAssetInterpretation(
  structure: AssetMarketStructure,
  indicators: AssetIndicators,
  changePct: number | null,
  isMock: boolean
): AssetInterpretation {
  const notes: string[] = [];
  if (isMock) {
    notes.push("Macro data from mock/fallback provider — interpret with low weight");
  }

  let momentum: MomentumLabel = "neutral";
  if (indicators.rsi14 !== null) {
    if (indicators.rsi14 > 58) momentum = "bullish";
    else if (indicators.rsi14 < 42) momentum = "bearish";
  }
  if (changePct !== null) {
    if (changePct > 0.8 && momentum === "neutral") momentum = "bullish";
    if (changePct < -0.8 && momentum === "neutral") momentum = "bearish";
  }

  const volatility: VolatilityLabel = (() => {
    const atrPct = indicators.atrPct;
    if (atrPct === null) return "normal";
    if (atrPct < 0.5) return "low";
    if (atrPct > 1.5) return "high";
    return "normal";
  })();

  let trendStrength: TrendStrengthLabel = "weak";
  if (indicators.adx14 !== null) {
    if (indicators.adx14 >= 30) trendStrength = "strong";
    else if (indicators.adx14 >= 20) trendStrength = "medium";
  } else if (structure.trend !== "neutral") {
    trendStrength = "medium";
  }

  let riskImpact: RiskImpactLabel = "neutral";
  if (structure.trend === "bullish" && momentum === "bullish") {
    riskImpact = "positive";
    notes.push("Trend and momentum aligned bullish");
  } else if (structure.trend === "bearish" && momentum === "bearish") {
    riskImpact = "negative";
    notes.push("Trend and momentum aligned bearish");
  }

  if (volatility === "high") {
    notes.push("Elevated volatility — wider stops may be required");
  }

  return { momentum, volatility, trendStrength, riskImpact, notes };
}
