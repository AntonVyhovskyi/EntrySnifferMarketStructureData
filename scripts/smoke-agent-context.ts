/**
 * Smoke test for GET /agentContext/:symbol.
 * Ensures SOLUSDT is monitored, calls the endpoint, prints a compact summary.
 *
 *   npx tsx scripts/smoke-agent-context.ts
 */

const BASE = process.env.SMOKE_BASE_URL ?? "http://localhost:8081";
const SYMBOL = process.env.SMOKE_SYMBOL ?? "SOLUSDT";

interface Nearest {
  mid: number;
  distancePct: number;
  distanceAtr: number | null;
}
interface ZoneMid {
  mid: number;
}
interface EntryContextBlock {
  marketState: { phase: string; direction: string; quality: number };
  zoneContext: {
    isInsideSupport: boolean;
    isInsideResistance: boolean;
    supportDistanceAtr: number | null;
    resistanceDistanceAtr: number | null;
    zoneCompression: boolean;
  };
  structureLevels: {
    longInvalidation: number | null;
    shortInvalidation: number | null;
    bullishBreakLevel: number | null;
    bearishBreakLevel: number | null;
  };
  entryConditions: { long: string[]; short: string[] };
  targetCandidates: {
    tp1: ZoneMid | null;
    tp2: ZoneMid | null;
    tp3: ZoneMid | null;
  };
  riskModel: {
    estimatedRiskReward: number | null;
    volatilityRisk: string;
    distanceToInvalidationAtr: number | null;
    distanceToTargetAtr: number | null;
  };
}
interface AgentCtx {
  symbol: string;
  currentPrice: number;
  meta: {
    dataStatus: string;
    timeframes: string[];
    warnings: string[];
  };
  supportResistance: {
    nearest: { support: Nearest[]; resistance: Nearest[] };
  };
  agentSummary: {
    direction: string;
    confidence: number;
    risk: string;
    mainReasons: string[];
    riskFlags: string[];
    missingData: string[];
  };
  entryContext: EntryContextBlock;
}

async function ensureSymbol(symbol: string): Promise<void> {
  const list = (await (await fetch(`${BASE}/symbols`)).json()) as {
    symbols: { symbol: string }[];
  };
  if (list.symbols.some((s) => s.symbol === symbol)) return;
  console.log(`+ adding ${symbol}`);
  const res = await fetch(`${BASE}/symbols`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      symbol,
      timeframes: ["1m", "5m", "15m", "1h"],
    }),
  });
  if (!res.ok && res.status !== 409) {
    throw new Error(`Add symbol failed: ${res.status} ${await res.text()}`);
  }
  await new Promise((r) => setTimeout(r, 2000));
}

function pad(label: string): string {
  return label.padEnd(22, " ");
}

async function main(): Promise<void> {
  await ensureSymbol(SYMBOL);
  const url = `${BASE}/agentContext/${SYMBOL}`;
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`HTTP ${res.status}: ${await res.text()}`);
    process.exit(1);
  }
  const ctx = (await res.json()) as AgentCtx;
  const ns = ctx.supportResistance.nearest.support[0];
  const nr = ctx.supportResistance.nearest.resistance[0];

  console.log("");
  console.log(`${pad("symbol")} ${ctx.symbol}`);
  console.log(`${pad("price")} ${ctx.currentPrice}`);
  console.log(`${pad("direction")} ${ctx.agentSummary.direction}`);
  console.log(`${pad("confidence")} ${ctx.agentSummary.confidence}`);
  console.log(`${pad("risk")} ${ctx.agentSummary.risk}`);
  console.log(`${pad("dataStatus")} ${ctx.meta.dataStatus}`);
  console.log(`${pad("timeframes")} ${ctx.meta.timeframes.join(", ")}`);
  console.log(`${pad("mainReasons")} ${ctx.agentSummary.mainReasons.join(" | ")}`);
  console.log(
    `${pad("nearest support")} ${
      ns ? `mid=${ns.mid} pct=${ns.distancePct}% atr=${ns.distanceAtr}` : "—"
    }`
  );
  console.log(
    `${pad("nearest resistance")} ${
      nr ? `mid=${nr.mid} pct=${nr.distancePct}% atr=${nr.distanceAtr}` : "—"
    }`
  );
  console.log(`${pad("riskFlags")} ${ctx.agentSummary.riskFlags.join(", ") || "—"}`);
  console.log(`${pad("missingData")} ${ctx.agentSummary.missingData.join(", ")}`);
  if (ctx.meta.warnings.length) {
    console.log(`${pad("warnings")} ${ctx.meta.warnings.join(", ")}`);
  }

  const ec = ctx.entryContext;
  console.log("");
  console.log("--- entryContext ---");
  console.log(`${pad("phase")} ${ec.marketState.phase}`);
  console.log(`${pad("direction")} ${ec.marketState.direction}`);
  console.log(`${pad("quality")} ${ec.marketState.quality}`);
  console.log(
    `${pad("zoneCompression")} ${ec.zoneContext.zoneCompression} (supATR=${ec.zoneContext.supportDistanceAtr}, resATR=${ec.zoneContext.resistanceDistanceAtr})`
  );
  console.log(`${pad("longInvalidation")} ${ec.structureLevels.longInvalidation}`);
  console.log(`${pad("shortInvalidation")} ${ec.structureLevels.shortInvalidation}`);
  console.log(`${pad("bullishBreakLevel")} ${ec.structureLevels.bullishBreakLevel}`);
  console.log(`${pad("bearishBreakLevel")} ${ec.structureLevels.bearishBreakLevel}`);
  console.log(`${pad("tp1")} ${ec.targetCandidates.tp1?.mid ?? "—"}`);
  console.log(`${pad("tp2")} ${ec.targetCandidates.tp2?.mid ?? "—"}`);
  console.log(`${pad("tp3")} ${ec.targetCandidates.tp3?.mid ?? "—"}`);
  console.log(`${pad("RR")} ${ec.riskModel.estimatedRiskReward ?? "—"} (volRisk=${ec.riskModel.volatilityRisk})`);
  console.log(`${pad("entry long ")} ${ec.entryConditions.long.join(" | ")}`);
  console.log(`${pad("entry short")} ${ec.entryConditions.short.join(" | ")}`);
  console.log("");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
