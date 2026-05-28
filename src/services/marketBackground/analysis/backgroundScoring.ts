import type { MacroProviderMode } from "../../../config/marketBackgroundConfig.js";
import type { BackgroundSymbol } from "../../../config/marketBackgroundConfig.js";
import { isCryptoBackgroundSymbol } from "../../../config/marketBackgroundConfig.js";
import type {
  AssetBackground,
  BackgroundSummary,
  BtcEthRelation,
  ConfidenceBreakdown,
  CryptoBias,
  DataQuality,
  GlobalBias,
  MacroBias,
  MarketBackgroundBody,
  RiskLevel,
} from "../types.js";

export interface ScoreInput {
  assets: Partial<Record<BackgroundSymbol, AssetBackground>>;
  dataQuality: DataQuality;
  macroProviderMode: MacroProviderMode;
}

function asset(symbol: BackgroundSymbol, assets: ScoreInput["assets"]) {
  return assets[symbol];
}

function priceAboveEma50(a: AssetBackground | undefined): boolean | null {
  if (!a?.indicators.ema50) return null;
  return a.quote.price > a.indicators.ema50;
}

function priceAboveEma200(a: AssetBackground | undefined): boolean | null {
  if (!a?.indicators.ema200) return null;
  return a.quote.price > a.indicators.ema200;
}

function changePct(a: AssetBackground | undefined): number | null {
  return a?.quote.changePct24h ?? a?.quote.changePctSession ?? null;
}

/** True when macro conclusions must not use fictitious headline bias. */
function macroDataIsMockOrFallback(input: ScoreInput): boolean {
  const { dataQuality, macroProviderMode } = input;
  if (macroProviderMode === "mock") return true;
  if (dataQuality.macro === "mock") return true;
  const macroSymbols = (
    ["XAUUSD", "WTI", "EURUSD", "SP500"] as BackgroundSymbol[]
  ).map((s) => input.assets[s]);
  const anyOk = macroSymbols.some((a) => a?.loadStatus === "ok");
  if (!anyOk) return true;
  return macroSymbols.some(
    (a) =>
      a?.loadStatus === "ok" && !a.dataReliability.isRealData
  );
}

function macroDataUnavailable(input: ScoreInput): boolean {
  return input.dataQuality.macro === "failed";
}

function clamp01100(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function computeStructureConfidence(
  assets: Partial<Record<BackgroundSymbol, AssetBackground>>
): number {
  const list = Object.values(assets).filter(
    (a): a is AssetBackground => !!a && a.loadStatus === "ok"
  );
  if (list.length === 0) return 0;
  let sum = 0;
  for (const a of list) {
    const hasSwing =
      a.marketStructure.lastSwingHigh !== null &&
      a.marketStructure.lastSwingLow !== null;
    const hasAdx = a.indicators.adx14 !== null;
    sum += hasSwing ? (hasAdx ? 85 : 70) : 45;
  }
  return clamp01100(sum / list.length);
}

function computeCryptoConfidence(
  assets: Partial<Record<BackgroundSymbol, AssetBackground>>,
  dq: DataQuality
): number {
  const btc = asset("BTCUSDT", assets);
  const eth = asset("ETHUSDT", assets);
  let score = 25;
  if (btc?.loadStatus === "ok") score += 30;
  if (eth?.loadStatus === "ok") score += 25;

  if (dq.crypto === "failed") return 0;
  if (dq.crypto === "partial") score -= 20;

  if (
    btc?.loadStatus === "ok" &&
    eth?.loadStatus === "ok" &&
    btc.marketStructure.trend === eth.marketStructure.trend &&
    btc.marketStructure.trend !== "neutral"
  ) {
    score += 15;
  }
  return clamp01100(score);
}

function computeRawMacroConfidence(
  assets: Partial<Record<BackgroundSymbol, AssetBackground>>
): number {
  const symbols: BackgroundSymbol[] = ["SP500", "XAUUSD", "EURUSD", "WTI"];
  let pts = 0;
  let n = 0;
  for (const s of symbols) {
    const a = asset(s, assets);
    if (a?.loadStatus !== "ok" || !a.dataReliability.isRealData) continue;
    n++;
    pts += 20;
    if (a.marketStructure.trend !== "neutral") pts += 5;
  }
  if (n === 0) return 0;
  return clamp01100(Math.min(100, pts + 10));
}

function computeMacroConfidenceBounded(input: ScoreInput): number {
  const { dataQuality } = input;
  if (dataQuality.macro === "failed") return 0;

  const raw = computeRawMacroConfidence(input.assets);
  if (input.macroProviderMode === "mock" || dataQuality.macro === "mock") {
    return Math.min(20, raw);
  }
  if (dataQuality.macro === "partial") {
    return Math.min(50, raw);
  }
  return clamp01100(raw);
}

function computeDataQualityPenalty(dataQuality: DataQuality): number {
  let p = Math.min(100, dataQuality.warnings.length * 10);
  if (dataQuality.crypto === "partial") p += 10;
  if (dataQuality.macro === "partial") p += 8;
  if (dataQuality.macro === "mock") p += 5;
  return Math.min(100, p);
}

function blendConfidence(breakdown: ConfidenceBreakdown): number {
  const { cryptoConfidence, macroConfidence, structureConfidence, dataQualityPenalty } =
    breakdown;
  const weighted =
    0.42 * cryptoConfidence +
    0.33 * macroConfidence +
    0.35 * structureConfidence -
    0.45 * Math.min(dataQualityPenalty, 80);
  return clamp01100(weighted);
}

export function buildBackgroundSummary(input: ScoreInput): BackgroundSummary {
  const { assets, dataQuality } = input;
  const btc = asset("BTCUSDT", assets);
  const eth = asset("ETHUSDT", assets);
  const sp = asset("SP500", assets);
  const gold = asset("XAUUSD", assets);
  const eur = asset("EURUSD", assets);
  const oil = asset("WTI", assets);

  const explanation: string[] = [];
  const mockMacro = macroDataIsMockOrFallback(input);
  const macroUnavailable = macroDataUnavailable(input);

  const cryptoConfidence = computeCryptoConfidence(assets, dataQuality);
  const macroConfidence = computeMacroConfidenceBounded(input);
  const structureConfidence = computeStructureConfidence(assets);
  const dataQualityPenalty = computeDataQualityPenalty(dataQuality);

  const breakdown: ConfidenceBreakdown = {
    cryptoConfidence,
    macroConfidence,
    structureConfidence,
    dataQualityPenalty,
  };

  let confidence = blendConfidence(breakdown);

  const capGlobalForMacro =
    mockMacro || macroUnavailable || dataQuality.macro === "mock";
  if (capGlobalForMacro) confidence = Math.min(confidence, 65);

  let cryptoBias: CryptoBias = "neutral";
  if (btc?.loadStatus === "ok") {
    if (btc.marketStructure.trend === "bullish" && (changePct(btc) ?? 0) > 0) {
      cryptoBias = "bullish";
    } else if (
      btc.marketStructure.trend === "bearish" &&
      (changePct(btc) ?? 0) < 0
    ) {
      cryptoBias = "bearish";
    } else if (btc.marketStructure.trend === "bullish") {
      cryptoBias = "bullish";
    } else if (btc.marketStructure.trend === "bearish") {
      cryptoBias = "bearish";
    }
  }
  if (eth?.loadStatus === "ok" && cryptoBias !== "neutral") {
    if (eth.marketStructure.trend === "bearish" && cryptoBias === "bullish") {
      cryptoBias = "neutral";
    }
    if (eth.marketStructure.trend === "bullish" && cryptoBias === "bearish") {
      cryptoBias = "neutral";
    }
  }

  let riskOnVotes = 0;
  let riskOffVotes = 0;
  let totalVotes = 0;

  const vote = (riskOn: boolean | null, noteOn?: string, noteOff?: string) => {
    if (riskOn === null) return;
    totalVotes++;
    if (riskOn) {
      riskOnVotes++;
      if (noteOn) explanation.push(noteOn);
    } else {
      riskOffVotes++;
      if (noteOff) explanation.push(noteOff);
    }
  };

  if (!mockMacro && !macroUnavailable && sp?.loadStatus === "ok") {
    const ch = changePct(sp);
    if (ch !== null) {
      vote(
        ch > 0.15,
        "S&P 500 is rising — macro risk appetite supportive",
        "S&P 500 is falling — macro headwind for risk assets"
      );
    }
    if (sp.marketStructure.trend === "bullish") {
      vote(true, "S&P 500 structure is bullish");
    } else if (sp.marketStructure.trend === "bearish") {
      vote(false, undefined, "S&P 500 structure is bearish");
    }
  }

  if (btc && btc.loadStatus === "ok") {
    const above50 = priceAboveEma50(btc);
    const above200 = priceAboveEma200(btc);
    if (above50 === true && above200 === true) {
      vote(true, "BTC is above EMA50 and EMA200 on primary timeframe");
    } else if (above50 === false && above200 === false) {
      vote(false, undefined, "BTC is below EMA50 and EMA200");
    } else if (above50 === false) {
      vote(false, undefined, "BTC is below EMA50");
    }
    const ch = changePct(btc);
    if (ch !== null && Math.abs(ch) > 0.3) {
      vote(
        ch > 0,
        `BTC 24h change +${ch.toFixed(2)}%`,
        `BTC 24h change ${ch.toFixed(2)}%`
      );
    }
  }

  if (
    eth &&
    btc &&
    eth.loadStatus === "ok" &&
    btc.loadStatus === "ok" &&
    !mockMacro
  ) {
    const ethCh = changePct(eth);
    const btcCh = changePct(btc);
    if (ethCh !== null && btcCh !== null) {
      if (ethCh > btcCh + 0.3) {
        vote(true, "ETH is outperforming BTC — crypto breadth improving");
      } else if (ethCh < btcCh - 0.3) {
        vote(false, undefined, "ETH is weaker than BTC — alt long confidence reduced");
      }
    }
  }

  if (!mockMacro && !macroUnavailable && gold?.loadStatus === "ok") {
    const ch = changePct(gold);
    if (ch !== null && ch > 0.6) {
      vote(false, undefined, "Gold is bid — possible defensive positioning");
    } else if (ch !== null && ch < -0.3) {
      vote(true, "Gold is not showing a panic bid");
    }
  }

  if (!mockMacro && !macroUnavailable && eur?.loadStatus === "ok") {
    const ch = changePct(eur);
    if (ch !== null && ch < -0.2) {
      vote(false, undefined, "EUR/USD is weakening — dollar strength headwind");
    } else if (ch !== null && ch > 0.15) {
      vote(true, "Dollar is not strongly rising vs euro");
    }
  }

  if (!mockMacro && !macroUnavailable && oil?.loadStatus === "ok") {
    const ch = changePct(oil);
    if (ch !== null && Math.abs(ch) > 2.5) {
      vote(
        false,
        undefined,
        "Oil is making a sharp move — potential risk-asset volatility"
      );
    }
  }

  let globalBias: GlobalBias = "mixed";
  if (mockMacro || macroUnavailable) {
    explanation.unshift(
      "Macro confirmation unavailable or mocked — global bias reflects crypto regime only."
    );
    if (cryptoBias === "bearish") {
      globalBias = "crypto_risk_off";
    } else {
      globalBias = "mixed";
    }
  } else {
    if (totalVotes >= 2) {
      const ratio = riskOnVotes / totalVotes;
      if (ratio >= 0.65) globalBias = "risk_on";
      else if (ratio <= 0.35) globalBias = "risk_off";
      else globalBias = "mixed";
    } else {
      globalBias = "mixed";
      explanation.push("Insufficient cross-asset votes — global bias mixed");
    }
    if (
      globalBias === "risk_off" &&
      cryptoBias === "bullish" &&
      btc?.loadStatus === "ok"
    ) {
      globalBias = "mixed";
      explanation.push(
        "Macro suggests risk-off but crypto disagrees — global bias labeled mixed."
      );
    }
  }

  let macroBias: MacroBias = "neutral";
  if (mockMacro) {
    macroBias = "unknown";
    explanation.push(
      "Macro bias unknown: headline macro series are mock/fallback — do not treat as factual macro."
    );
  } else if (macroUnavailable) {
    macroBias = "unknown";
    explanation.push("Macro data unavailable — macro bias unknown.");
  } else if (sp?.loadStatus === "ok") {
    const spCh = changePct(sp);
    const goldCh = changePct(gold);
    let supportive = 0;
    let hostile = 0;
    if (spCh !== null && spCh > 0.1) supportive++;
    if (spCh !== null && spCh < -0.1) hostile++;
    if (goldCh !== null && goldCh > 0.5) hostile++;
    if (eur && changePct(eur) !== null && changePct(eur)! < -0.15) hostile++;
    if (supportive > hostile && supportive >= 1) macroBias = "supportive";
    else if (hostile > supportive && hostile >= 1) macroBias = "hostile";
    else if (supportive > 0 && hostile > 0) macroBias = "mixed";
  }

  let btcEthRelation: BtcEthRelation = "mixed";
  if (btc?.loadStatus === "ok" && eth?.loadStatus === "ok") {
    const btcStrong =
      btc.marketStructure.trend !== "bearish" &&
      (priceAboveEma50(btc) ?? false);
    const ethStrong =
      eth.marketStructure.trend !== "bearish" &&
      (priceAboveEma50(eth) ?? false);
    const btcCh = changePct(btc) ?? 0;
    const ethCh = changePct(eth) ?? 0;

    if (btcStrong && ethStrong) btcEthRelation = "both_strong";
    else if (!btcStrong && !ethStrong) btcEthRelation = "both_weak";
    else if (btcCh > ethCh + 0.25) btcEthRelation = "btc_leading";
    else if (ethCh > btcCh + 0.25) btcEthRelation = "eth_leading";
    else btcEthRelation = "mixed";
  }

  let riskLevel: RiskLevel = "medium";
  const highVolCount = [btc, eth, sp, oil].filter(
    (a) => a?.interpretation.volatility === "high"
  ).length;
  const riskyGlobal =
    globalBias === "risk_off" || globalBias === "crypto_risk_off";
  if (highVolCount >= 2 || riskyGlobal) riskLevel = "high";
  else if (globalBias === "risk_on" && cryptoBias === "bullish" && highVolCount === 0) {
    riskLevel = "low";
  }

  const altNotes: string[] = [];
  let longSupport: "favorable" | "neutral" | "unfavorable" = "neutral";
  let shortSupport: "favorable" | "neutral" | "unfavorable" = "neutral";

  const riskOnBackdrop = globalBias === "risk_on";
  const riskOffBackdrop =
    globalBias === "risk_off" || globalBias === "crypto_risk_off";

  if (riskOnBackdrop && cryptoBias === "bullish") {
    longSupport = "favorable";
    altNotes.push("Risk-supportive backdrop with bullish crypto favors alt-long scenarios.");
  } else if (riskOffBackdrop || cryptoBias === "bearish") {
    longSupport = "unfavorable";
    altNotes.push("Risk-off / bearish crypto regime reduces alt-long scenario quality.");
  }

  if (riskOffBackdrop && cryptoBias === "bearish") {
    shortSupport = "favorable";
    altNotes.push("Bearish crypto with defensive regime supports alt-short scenarios.");
  } else if (riskOnBackdrop && cryptoBias === "bullish") {
    shortSupport = "unfavorable";
  }

  if (btcEthRelation === "eth_leading" && longSupport !== "unfavorable") {
    altNotes.push("ETH leading BTC — broader alt participation possible.");
  }
  if (btcEthRelation === "both_weak") {
    longSupport = "unfavorable";
    shortSupport = "favorable";
    altNotes.push("Both BTC and ETH weak — caution on alt longs.");
  }

  return {
    globalBias,
    cryptoBias,
    macroBias,
    btcEthRelation,
    riskLevel,
    confidence,
    confidenceBreakdown: breakdown,
    explanation: explanation.slice(0, 14),
    altcoinScenarioSupport: {
      long: longSupport,
      short: shortSupport,
      notes: altNotes,
    },
  };
}

export function buildDataQuality(
  assets: Partial<Record<BackgroundSymbol, AssetBackground>>,
  warnings: string[]
): DataQuality {
  const cryptoAssets = Object.entries(assets).filter(([sym]) =>
    isCryptoBackgroundSymbol(sym)
  );
  const macroAssets = Object.entries(assets).filter(
    ([sym]) => !isCryptoBackgroundSymbol(sym)
  );

  const cryptoOk = cryptoAssets.every(([, a]) => a?.loadStatus === "ok");
  const cryptoAny = cryptoAssets.some(([, a]) => a?.loadStatus === "ok");
  const macroMock =
    macroAssets.some(
      ([, a]) =>
        a?.loadStatus === "ok" &&
        (a.quote.dataSource === "mock" || a.quote.dataSource === "fallback")
    ) ?? false;

  const macroOkAll = macroAssets.every(([, a]) => a?.loadStatus === "ok");
  const macroAnyOk = macroAssets.some(([, a]) => a?.loadStatus === "ok");

  let crypto: DataQuality["crypto"] = "ok";
  if (!cryptoAny) crypto = "failed";
  else if (!cryptoOk) crypto = "partial";

  let macro: DataQuality["macro"] = "ok";
  if (!macroAnyOk) macro = "failed";
  else if (!macroOkAll) macro = "partial";
  else if (macroMock) macro = "mock";

  return { crypto, macro, warnings };
}

export function finalizePayloadStatus(
  body: Omit<MarketBackgroundBody, "status">
): "ok" | "partial" | "error" {
  const loaded = Object.values(body.assets).filter(
    (a) => a?.loadStatus === "ok"
  ).length;
  if (loaded === 0) return "error";
  if (loaded < Object.keys(body.assets).length) return "partial";
  return "ok";
}
