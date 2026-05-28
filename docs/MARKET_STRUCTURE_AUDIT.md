# Market Structure — Pre-Merge Audit

## 1. Lookahead-bias audit

Every detector in `src/services/marketStructure/` reads only data the live
system would have available at the moment the latest candle closes.

| File | Audit |
|---|---|
| `marketStructureBuilder.ts` | First line: `const closed = allCandles.filter(c => c.isClosed)`. All downstream code receives only **closed** candles. The forming bar is never consumed. |
| `zones/swingDetector.ts` | Iterates `i` in `[swingLeft, candles.length - swingRight)`. The last `swingRight` bars **cannot** produce a confirmed pivot. This is a confirmation lag, not lookahead — in live mode the pivot is published `swingRight` bars after it forms. |
| `bosDetector.ts` | Reads `candles[lastIdx].close` and **filters swings with `index < lastIdx`**, i.e. a swing must already exist before the breakout candle to count as a level. |
| `chochDetector.ts` | Reads `candles[lastIdx].close`. Previous trend state is computed from `highs.slice(0, -1)` / `lows.slice(0, -1)` — the **most recent pivot is excluded** so the test reflects state BEFORE the candidate reversal. |
| `rangeDetector.ts` | Uses `candles.slice(-LOOKBACK)` — last 15 closed candles, no forward reference. |
| `structureDetector.ts` | Pure function over `highs` / `lows` arrays; no candle index lookups. |

Conclusion: **no future bars are read by any detector**.

## 2. False-BOS prevention

A break is now ignored when the breakout candle's body is less than 30% of
its full range:

```ts
const bodyRatio = body / range;
if (bodyRatio < 0.3) return { active: false, bodyRangeFilterApplied: true, ... };
```

This eliminates wick-only stop hunts. The decision is exposed via
`diagnostics.bodyRangeFilterApplied`.

## 3. Cache strategy

In-memory TTL map at `src/services/marketStructure/marketStructureCache.ts`.

- **TTL**: `MARKET_STRUCTURE_CACHE_TTL_MS` (default 5000 ms)
- **Key**: `${symbol}:${tf}:${lastClosedTs}`
- **Self-invalidating**: when a new candle closes, `lastClosedTs` changes →
  key changes → new computation.
- **Size cap**: 1000 entries, FIFO eviction.

No Redis. No background task. No flush logic.

## 4. Config flag

`marketConfig.marketStructureEnabled` (env: `MARKET_STRUCTURE_ENABLED`).
Default `true`. Set to `false` or `0` to disable computation entirely —
`marketStructure` becomes `null` in snapshot/context responses and
`GET /marketStructure/:symbol` returns 503.

## 5. Score vs. Confidence

| Field | Meaning | Source |
|---|---|---|
| `score` 0..100 | Setup quality — how favourable the structure looks for entry. | Weighted blend: structure (35%), BOS (20%), EMA alignment (15%), impulse (15%), HTF agreement (15%). |
| `confidence` 0..100 | Read certainty — how trustworthy the analysis is. Independent. | Blend: data sufficiency, clean trend, low wick noise, state clarity, fewer risk flags, structure freshness, BOS confirmation. |

A clean LH-LL bearish setup near the end of the dataset can have high
`confidence` but low `score` (bad for long entries). A messy market can
have a moderate `score` due to BOS+EMA tailwind but low `confidence`.

## 6. Diagnostics shape

```jsonc
{
  "swingsDetected": { "highs": 11, "lows": 12 },
  "bosCandidates": 2,
  "chochCandidates": 1,
  "barsSinceBos": 3,
  "barsSinceChoch": 17,
  "rangeReason": "range_inactive(adxProxy=44.32,weakTrend=false,emaFlat=false,fitsIn2Atr=true)",
  "candleCount": 1000,
  "closedCandleCount": 999,
  "atrUsed": 0.215,
  "bodyRangeFilterApplied": false,
  "computedAt": 1779154800000,
  "cacheHit": true
}
```

Returned by `GET /marketStructure/:symbol` only (not by `/snapshot`).

## 7. Benchmark — `/snapshot`, `/context`, `/marketStructure`

Test setup: localhost, single-process Node 22, 1000 candles per timeframe
per symbol, 20 iterations per symbol, sequential. With TTL=5s cache, only
the first request per (symbol,tf,lastClosedTs) computes; the rest are
cache hits.

| Symbols | Endpoint | p50 | p95 | avg |
|---|---|---|---|---|
| 1   | `/snapshot/:symbol`              | 6.7 ms | 30.7 ms | 7.7 ms  |
| 1   | `/context/:symbol`               | 24.8 ms | 45.1 ms | 27.4 ms |
| 1   | `/marketStructure/:symbol?tf=1h` | 2.5 ms | 4.1 ms  | 2.7 ms  |
| 5   | `/snapshot/:symbol`              | 2.0 ms | 5.8 ms  | 2.6 ms  |
| 5   | `/context/:symbol`               | 6.9 ms | 10.7 ms | 7.1 ms  |
| 5   | `/marketStructure/:symbol?tf=1h` | 0.9 ms | 1.4 ms  | 1.0 ms  |
| 20  | `/snapshot/:symbol`              | 2.4 ms | 4.0 ms  | 2.6 ms  |
| 20  | `/context/:symbol`               | 7.9 ms | 11.0 ms | 8.0 ms  |
| 20  | `/marketStructure/:symbol?tf=1h` | 1.3 ms | 2.1 ms  | 1.4 ms  |

Observations:
- `/snapshot` p95 stays under 6 ms at 20 symbols thanks to the 5 s cache —
  cold cost for a single TF is roughly 2–3 ms × 4 TFs = ~12 ms (visible in
  the 1-symbol, 20-iter p95 of ~30 ms where the very first call dominates).
- `/context` is heaviest (snapshot + levels + nearest + recent candles)
  but still p95 ≈ 11 ms at 20 symbols.
- `/marketStructure` is the cheapest endpoint and is fully cached.

Reproduce: keep service running on `:8081`, then:

```bash
npx tsx scripts/benchmark.ts
```

Env knobs:
- `BENCH_BASE_URL` (default `http://localhost:8081`)
- `BENCH_ITERS` (default 30)

