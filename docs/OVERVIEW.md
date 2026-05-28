# Service Overview (context for consulting another AI)

> Short, self-contained snapshot of the current implementation. Share this file when asking another AI what to add and how.

## What it is

Standalone TypeScript microservice that:

1. Pulls historical OHLCV candles from **Binance Futures REST** (`/fapi/v1/klines`).
2. Keeps the cache live via **Binance Futures kline WebSockets**.
3. Computes **support / resistance zones**, market snapshot, **production-grade market structure** (BOS / CHOCH / range / quality / risk), and an aggregated context object for an AI trading agent.
4. Exposes everything over a small **HTTP REST API**.
5. Provides a dedicated `/market-background` module for global risk context (BTC/ETH + macro proxies) with cache-only read and explicit refresh endpoint.

It is a building block, **not a trading bot**. No AI/LLM, no order execution, no database, no WebSocket out to clients, no frontend.

## Tech stack

- Node.js 22, TypeScript 5 (strict, ESM)
- Express 4 for HTTP
- `ws` for WebSocket client to Binance
- `tsx` for dev / start (no build needed locally)
- Node built-in `node:test` for unit tests
- No DB, no Redis, no message broker, no auth

## Architecture (one paragraph)

`MarketDataManager` owns one `CandleCache` (in-memory `Map<symbol → Map<tf → Candle[]>>`, max 2000 candles/tf), one `BinanceFuturesHistoryClient` (fetch), and per-symbol `SymbolManager` entries that each hold a `BinanceKlineWs` per timeframe. On `POST /symbols` it backfills history then opens WS streams; the WS handler upserts candles by `ts` (replace last on equal ts, push on new). All derived data (swings, zones, snapshot, market structure, levels, context) is **computed on request** from cached closed candles. The only background process is the WS reconnect loop. A small in-memory TTL cache (5 s, keyed by `symbol+tf+lastClosedTs`) sits in front of the market-structure computation so repeated calls within one candle are free.

## Current capabilities

### Market data
- Add / remove / reload symbols at runtime (capped at 20 active).
- 4 default timeframes: `1m`, `5m`, `15m`, `1h` (allowed set: `1m, 3m, 5m, 15m, 30m, 1h, 4h, 1d`).
- 1000 historical candles loaded per (symbol, tf) on add.
- Per-symbol-per-tf WebSocket with exponential reconnect backoff (1s → 30s cap), failures isolated.
- WS status exposed: `connecting | open | closed | error`.

### Zone detection pipeline
1. Filter to closed candles only (no leakage; `swingRight` = pivot confirmation lag).
2. Swing high/low detection (`swingLeft` / `swingRight` = 3/3).
3. Cluster nearby swings using tolerance `ATR × zoneAtrMultiplier` (default 0.5).
4. Score each cluster: `touches`, `freshness`, `distance`, `volume`, weighted by timeframe (1m=0.7 … 1h=1.4, 4h=1.8).
5. Filter: `minTouches`, `maxDistancePct`, `maxZoneWidthAtr`.
6. Sort by strength, cap at 20 (`/zones`) or 50 (`/levels`, `/context`).

### Market snapshot (per timeframe)
- Trend (EMA20/50/200 alignment), ATR + ATR%, Wilder RSI(14).
- Legacy shallow structure label: `HH-HL` / `LH-LL` / mixed (retained for backward compat).
- Full **MarketStructure** block (see below).
- Last close, change %.
- Plus day range (`high`, `low`, `positionPct`).

### Market structure module (`src/services/marketStructure/`)
Pure functions, compute-on-request, gated by `MARKET_STRUCTURE_ENABLED` (default `true`):

- **Swing-based trend state**: `HH_HL` / `LH_LL` / `mixed` / `compression` (pivots within 0.3 ATR) / `expansion` (pivots beyond 2 ATR).
- **Direction**: `bullish` / `bearish` / `range` / `transition`.
- **BOS** (Break of Structure): last closed candle's close crosses the most recent prior swing high/low. Confirmed when `|close − level| / ATR ≥ 0.3`. False breaks are filtered when `body / range < 0.3` (wick-only rejection).
- **CHOCH** (Change of Character): previous trend (excluding the most recent pivot) was LH-LL and price closes above the prior swing high (bullish CHOCH), or mirror.
- **Range**: ADX-proxy < 20 OR EMA20/50 flat within 0.5 ATR, AND last 15 candles fit in ≤ 2 ATR.
- **Quality scores** (0..1): `cleanTrend`, `impulseStrength`, `pullbackHealth`, `wickNoise`, `structureFreshness`.
- **Score (0..100)** = setup quality. Weighted blend: structure 35% + BOS 20% + EMA alignment 15% + impulse 15% + HTF agreement 15%.
- **Confidence (0..100)** = certainty of the read, **independent of score**. Blend of data sufficiency, cleanness, state clarity, fewer risk flags, structure freshness, BOS confirmation.
- **HTF agreement** — lower TFs read the directions of computed higher TFs and feed it into their score.
- **Risk flags**: `late_entry`, `near_resistance`, `near_support`, `mixed_structure`, `weak_break`, `overextended`, `range_market`.
- **Diagnostics** (debug endpoint only): `swingsDetected`, `bosCandidates`, `chochCandidates`, `barsSinceBos`, `barsSinceChoch`, `rangeReason`, `candleCount`, `closedCandleCount`, `atrUsed`, `bodyRangeFilterApplied`, `computedAt`, `cacheHit`.

Lookahead-bias audit: documented in [`docs/MARKET_STRUCTURE_AUDIT.md`](MARKET_STRUCTURE_AUDIT.md). All detectors consume closed candles only; `swingRight` is confirmation lag, not future leakage.

### Aggregate views
- `nearest` — 3 closest support + 3 closest resistance.
- `levels` — all zones split by side, sorted by price, with `distanceAtr`, summary (nearest + strongest per side).
- `context` — snapshot (with market structure) + levels + nearest + last N candles, ~14 KB JSON, designed to drop into an LLM prompt.
- `market-background` — global market regime context with:
  - per-asset quote/structure/indicators/interpretation
  - `dataReliability` (provider, real-vs-mock, stale, candleCount, lastCandleTs, warnings)
  - summary-level `confidenceBreakdown` and capped macro confidence rules.

## API surface

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Service + cache status |
| GET / POST | `/symbols` | List / add |
| GET / DELETE | `/symbols/:s` | Single status / remove |
| POST | `/symbols/:s/reload` | Reload history + WS |
| GET | `/candles/:s/:tf` | Raw OHLCV (`?limit=&closedOnly=`) |
| GET | `/zones/:s` | Top 20 zones (legacy flat) |
| POST | `/zones/detect` | Zones from request-body candles |
| GET | `/snapshot/:s` | Trend + ATR + RSI + EMA + marketStructure per TF |
| GET | `/nearest/:s` | 3 + 3 closest zones |
| GET | `/levels/:s` | Full S/R map (`?maxDistancePct=&minStrength=&timeframes=`) |
| GET | `/context/:s` | Aggregated context for AI agent |
| GET | `/marketStructure/:s` | Standalone structure + diagnostics (`?tf=1h`) |
| GET | `/market-background` | Cache-only global context snapshot |
| POST | `/market-background/refresh` | Force refresh global context via REST providers |
| GET | `/market-background/health` | Background cache/provider health |

All responses JSON. Errors: `{ error: true, message, details }`. When `MARKET_STRUCTURE_ENABLED=false`: `/marketStructure/:s` returns 503 and snapshot/context emit `marketStructure: null`.

Full reference: [`docs/API.md`](API.md).

## Performance (measured)

Localhost, single Node process, 1000 candles/tf, sequential calls (see [`docs/MARKET_STRUCTURE_AUDIT.md`](MARKET_STRUCTURE_AUDIT.md) for full numbers):

| Symbols | `/snapshot` p95 | `/context` p95 | `/marketStructure` p95 |
|---|---|---|---|
| 1   | 30.7 ms (cold) | 45.1 ms | 4.1 ms |
| 5   | 5.8 ms | 10.7 ms | 1.4 ms |
| 20  | 4.0 ms | 11.0 ms | 2.1 ms |

The 5 s TTL cache on market-structure brings subsequent calls within one candle close to free.

## File layout

```
src/
  index.ts                            # entry
  app.ts                              # Express wiring
  config/marketConfig.ts              # ports, flags, TTLs, env
  types/{candles,zones,market}.ts
  services/
    marketData/
      candleCache.ts                  # in-memory cache + upsert
      binanceHistoryClient.ts         # REST klines
      binanceKlineWs.ts               # WS client + reconnect
      symbolManager.ts                # per-symbol bookkeeping
      marketDataManager.ts            # orchestrator
    zones/
      swingDetector.ts                # pivots
      zoneClusterer.ts                # ATR-tolerance grouping
      zoneScorer.ts                   # strength + reason text
      multiTimeframeZones.ts          # pipeline + validation
    marketSnapshot/
      snapshotBuilder.ts              # EMA/RSI/ATR/trend + MS integration
      nearestZones.ts                 # 3+3 nearest
      levelsBuilder.ts                # full S/R map
      contextBuilder.ts               # aggregate for agent
    marketStructure/
      types.ts                        # MarketStructure, Diagnostics, Result
      structureDetector.ts            # HH_HL / LH_LL / compression / expansion
      bosDetector.ts                  # Break of Structure + body filter
      chochDetector.ts                # Change of Character
      rangeDetector.ts                # ADX-proxy + EMA flatness + ATR fit
      marketStructureBuilder.ts       # orchestrator + score + confidence + flags
      marketStructureCache.ts         # 5 s TTL keyed by symbol+tf+lastClosedTs
      marketStructureBuilder.spec.ts  # 23 unit tests (node:test)
    marketBackground/
      types.ts                        # payload, confidence breakdown, reliability
      marketBackgroundCache.ts        # in-memory last snapshot
      marketBackgroundService.ts      # refresh/cache logic + provider orchestration
      analysis/
        indicators.ts                 # EMA/RSI/ATR/ADX/VWAP
        marketStructure.ts            # light structure for macro/crypto assets
        backgroundScoring.ts          # global bias + confidence caps
      providers/
        BinanceMarketProvider.ts      # crypto via Binance REST only
        ExternalMacroProvider.ts      # stooq/external adapter + fallback path
        MockMacroProvider.ts          # deterministic fallback series
      marketBackgroundScoring.spec.ts # confidence cap + failure-mode tests
  routes/                             # one router per resource
  controllers/                        # one controller per resource
  utils/{atr,indicators,normalize,validation,logger}.ts

scripts/
  benchmark.ts                        # /snapshot, /context, /marketStructure p95

docs/
  API.md                              # full REST reference
  OVERVIEW.md                         # this file
  MARKET_STRUCTURE_AUDIT.md           # lookahead audit + cache + benchmark
```

## Design decisions (deliberately NOT implemented)

- **No database / Redis / persistence** — cache rebuilds from REST in ~5–10s on restart.
- **No auth** — intended for local / private network. Add `x-api-key` middleware when exposing.
- **No background recomputation** — zones / snapshot / structure computed only on request (5 s TTL on structure only).
- **No outbound WebSocket / push** — clients pull on their own cadence.
- **No exchange abstraction layer** — Binance Futures only; refactor when a second exchange is needed.
- **No order book / trades / liquidations** — out of scope; should be separate services.
- **No backtesting, no signals, no positions** — explicitly excluded.

## Known limitations / open questions

Things I am aware of and would consult on before changing:

1. **Graceful shutdown** is missing — SIGINT just kills the process; WS reconnect schedulers may not be cleared cleanly.
2. **No request logging middleware** — debugging agent traffic is harder than it needs to be.
3. **No symbol persistence** — `POST /symbols` has to be replayed after every restart (current `startupSymbols: []` config exists but is empty).
4. **Response caching is partial** — only market-structure is cached (5 s TTL). `/zones`, `/levels`, `/context` recompute on every request. Cheap at low QPS, but extending the same TTL pattern there would help under bursty agent traffic.
5. **No `/metrics`** — production observability is nil; counts of active WS, request latency, errors are not exposed.
6. **Single-source** — Binance only; if BTC/ETH spot or other venues become relevant, current code is not pluggable.
7. **Volume score is naive** — mean ratio of touch volumes vs. simple average; no recency weighting or outlier handling.
8. **Zone IDs are min/max keyed** — fine for stable clusters but a zone can churn IDs across reloads if the cluster boundary shifts by one cent.
9. **No concurrency control on `POST /symbols/:s/reload`** — overlapping reloads on the same symbol could double-open WS briefly.
10. **CHOCH heuristic is two-pivot deep** — only looks at the previous trend state from the two pivots before the candidate reversal. Multi-leg reversal detection (3+ swings, displacement filter, fair-value-gap interaction) is not modelled.
11. **ADX-proxy in rangeDetector is a simplification** — real Wilder ADX is not computed; in fast-trend regimes the proxy can disagree with classical ADX.

## Suggested questions for the second AI

When asking another model what to add / how, frame around these:

- "Given this stack, what's the minimum I need to make the service production-deployable for a single trading-agent consumer?" (auth + shutdown + logging + Docker)
- "How should I extend the 5 s TTL cache pattern to `/zones` / `/levels` / `/context` without introducing Redis?"
- "What's the cleanest way to add a second exchange (e.g. Bybit) without rewriting the data layer?"
- "What additional features (order-flow proxies, funding, OI deltas, liquidations) would meaningfully improve the AI agent's edge beyond zones + MarketStructure?"
- "Should the agent context be one fat endpoint (`/context`), several tool-style endpoints, or both? Current shape: snapshot+levels+nearest+candles."
- "How would you validate that the BOS / CHOCH / score readings are actually predictive (offline study) using just the cached candle history?"
- "Confidence and score are independent — is the split intuitive enough, or should we publish them as a single weighted figure for downstream consumers?"

## Runtime defaults

| Setting | Default | Env override |
|---|---|---|
| `port` | 8081 | `PORT` |
| `binanceFuturesRestBaseUrl` | `https://fapi.binance.com` | `BINANCE_FUTURES_REST_URL` |
| `binanceFuturesWsBaseUrl` | `wss://fstream.binance.com/ws` | `BINANCE_FUTURES_WS_URL` |
| `defaultTimeframes` | `1m, 5m, 15m, 1h` | — |
| `historyLimit` | 1000 | — |
| `maxCandlesPerTimeframe` | 2000 | — |
| `maxActiveSymbols` | 20 | — |
| `marketStructureEnabled` | `true` | `MARKET_STRUCTURE_ENABLED` |
| `marketStructureCacheTtlMs` | 5000 | `MARKET_STRUCTURE_CACHE_TTL_MS` |
| Zone `swingLeft/swingRight` | 3 / 3 | — |
| Zone `atrPeriod` | 14 | — |
| Zone `zoneAtrMultiplier` | 0.5 | — |
| Zone `minTouches` | 2 | — |
| Zone `maxDistancePct` | 8 (15 for `/levels`, `/context`) | — |
| Zone `maxZoneWidthAtr` | 1.5 | — |
| BOS `confirmAtrMultiple` | 0.3 | — |
| BOS `minBodyRangeRatio` | 0.3 | — |
