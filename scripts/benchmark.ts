/**
 * Benchmarks /snapshot and /context endpoints with 1 / 5 / 20 symbols.
 * Server must already be running on http://localhost:8081.
 *
 *   npx tsx scripts/benchmark.ts
 */

const BASE = process.env.BENCH_BASE_URL ?? "http://localhost:8081";
const ITERS = Number(process.env.BENCH_ITERS) || 30;

const POOL_20 = [
  "BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT",
  "ADAUSDT", "DOGEUSDT", "AVAXUSDT", "DOTUSDT", "LINKUSDT",
  "LTCUSDT", "TRXUSDT", "MATICUSDT", "ATOMUSDT", "NEARUSDT",
  "OPUSDT", "ARBUSDT", "APTUSDT", "SUIUSDT", "TONUSDT",
];

async function http<T>(path: string, init?: RequestInit): Promise<T | null> {
  const r = await fetch(`${BASE}${path}`, init);
  if (!r.ok) {
    const txt = await r.text().catch(() => "");
    console.warn(`  ! ${r.status} ${path}: ${txt.slice(0, 120)}`);
    return null;
  }
  return (await r.json()) as T;
}

async function ensureSymbols(symbols: string[]): Promise<void> {
  const existing = await http<{ symbols: { symbol: string }[] }>("/symbols");
  const have = new Set((existing?.symbols ?? []).map((s) => s.symbol));
  for (const sym of symbols) {
    if (have.has(sym)) continue;
    console.log(`  + adding ${sym}`);
    const res = await fetch(`${BASE}/symbols`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol: sym, timeframes: ["1m", "5m", "15m", "1h"] }),
    });
    if (!res.ok && res.status !== 409) {
      console.warn(`    failed ${sym}: ${res.status}`);
    }
  }
  // Wait briefly for history to settle.
  await new Promise((r) => setTimeout(r, 1500));
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return sorted[idx];
}

function p50(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function timeIt(path: string): Promise<number> {
  const t0 = process.hrtime.bigint();
  await http(path);
  const t1 = process.hrtime.bigint();
  return Number(t1 - t0) / 1_000_000;
}

async function benchEndpoint(
  label: string,
  endpoint: (sym: string) => string,
  symbols: string[]
): Promise<void> {
  const samples: number[] = [];
  for (let i = 0; i < ITERS; i++) {
    for (const sym of symbols) {
      samples.push(await timeIt(endpoint(sym)));
    }
  }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  console.log(
    `  ${label.padEnd(36)} N=${samples.length}  p50=${p50(samples).toFixed(1).padStart(7)}ms  p95=${p95(samples).toFixed(1).padStart(7)}ms  avg=${avg.toFixed(1)}ms`
  );
}

async function main(): Promise<void> {
  const scenarios: { n: number; symbols: string[] }[] = [
    { n: 1, symbols: POOL_20.slice(0, 1) },
    { n: 5, symbols: POOL_20.slice(0, 5) },
    { n: 20, symbols: POOL_20.slice(0, 20) },
  ];

  for (const scenario of scenarios) {
    console.log(`\n=== ${scenario.n} symbols ===`);
    await ensureSymbols(scenario.symbols);

    await benchEndpoint(
      `/snapshot/:symbol (${scenario.n} sym)`,
      (s) => `/snapshot/${s}`,
      scenario.symbols
    );
    await benchEndpoint(
      `/context/:symbol  (${scenario.n} sym)`,
      (s) => `/context/${s}`,
      scenario.symbols
    );
    await benchEndpoint(
      `/marketStructure/:symbol?tf=1h (${scenario.n} sym)`,
      (s) => `/marketStructure/${s}?tf=1h`,
      scenario.symbols
    );
    await benchEndpoint(
      `/agentContext/:symbol  (${scenario.n} sym)`,
      (s) => `/agentContext/${s}`,
      scenario.symbols
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
