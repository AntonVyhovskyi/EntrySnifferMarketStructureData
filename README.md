# Market Data + S/R + Market Structure Microservice

Standalone TypeScript service for Binance Futures OHLCV ingestion, support/resistance detection, market structure analysis, and global market background context. JSON-only API for downstream AI trading agents — no LLM, trade signals, order execution, database, or frontend.

## Features

- Historical klines via Binance Futures REST (`/fapi/v1/klines`)
- Live updates via Binance Futures kline WebSockets (per symbol + timeframe)
- In-memory candle cache with upsert and rolling trim
- Dynamic symbol add / remove / reload
- Multi-timeframe S/R zones (swing → cluster → score → filter)
- Market snapshot (EMA / RSI / ATR / structure / day range)
- Full S/R map (`/levels`) and aggregated agent context (`/context`)
- Production market structure endpoint (`/marketStructure/:symbol`)
- One-call AI payload with entry planning context (`/agentContext/:symbol`)
- Global market background module (`/market-background`) with:
  - cache-only read (`GET /market-background`)
  - explicit refresh (`POST /market-background/refresh`)
  - health/status (`GET /market-background/health`)
  - confidence caps and reliability flags for mock/partial macro data

## Quick start

```bash
npm install
npm run dev
```

Service runs on `http://localhost:8081` by default. Set `PORT` env to override.

```bat
curl.exe http://localhost:8081/health

curl.exe -X POST http://localhost:8081/symbols ^
  -H "Content-Type: application/json" ^
  -d "{\"symbol\":\"BTCUSDT\",\"timeframes\":[\"1m\",\"5m\",\"15m\",\"1h\"]}"

curl.exe "http://localhost:8081/levels/BTCUSDT?maxDistancePct=15"
curl.exe "http://localhost:8081/context/BTCUSDT"
curl.exe "http://localhost:8081/market-background"
curl.exe -X POST "http://localhost:8081/market-background/refresh?tf=1h"
```

## Documentation

Full REST reference: [`docs/API.md`](docs/API.md)

## API at a glance

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Service status, cache sizes |
| GET / POST | `/symbols` | List / add monitored symbols |
| GET / DELETE | `/symbols/:symbol` | Single symbol status / remove |
| POST | `/symbols/:symbol/reload` | Reload history + reconnect WS |
| GET | `/candles/:symbol/:timeframe` | Raw OHLCV from cache |
| GET | `/zones/:symbol` | Top 20 zones (flat) |
| POST | `/zones/detect` | Detect zones from request-body candles |
| GET | `/snapshot/:symbol` | Trend + ATR + RSI + EMA per timeframe |
| GET | `/nearest/:symbol` | 3 + 3 closest zones |
| GET | `/levels/:symbol` | Full S/R map (configurable range) |
| GET | `/context/:symbol` | Aggregated context for AI agent |
| GET | `/marketStructure/:symbol` | BOS/CHOCH/range structure (+ diagnostics by tf) |
| GET | `/agentContext/:symbol` | One-call AI context (summary + entryContext) |
| GET | `/market-background` | Global market context from cache only |
| POST | `/market-background/refresh` | Refresh global context via REST providers |
| GET | `/market-background/health` | Background cache/provider health |

Error format: `{ "error": true, "message": "...", "details": {} }`

### Market background response shape (flattened)

`GET /market-background` and `POST /market-background/refresh` use the same flat shape:

```json
{
  "status": "ok",
  "source": "cache",
  "generatedAt": 1770000000000,
  "cacheAgeMs": 45000,
  "primaryTimeframe": "1h",
  "dataQuality": {},
  "summary": {
    "confidence": 61,
    "confidenceBreakdown": {
      "cryptoConfidence": 84,
      "macroConfidence": 20,
      "structureConfidence": 73,
      "dataQualityPenalty": 18
    }
  },
  "assets": {
    "BTCUSDT": {
      "quote": {},
      "dataReliability": {
        "provider": "binance_futures",
        "isRealData": true,
        "isStale": false,
        "candleCount": 500,
        "lastCandleTs": 1770000000000,
        "warnings": []
      }
    }
  }
}
```

If cache is empty:

```json
{
  "status": "empty_cache",
  "message": "Market background cache is empty. Call POST /market-background/refresh first."
}
```

## Config (`src/config/marketConfig.ts`)

| Field | Default |
|-------|---------|
| `port` | 8081 |
| `defaultTimeframes` | `1m, 5m, 15m, 1h` |
| `historyLimit` | 1000 |
| `maxCandlesPerTimeframe` | 2000 |
| `maxActiveSymbols` | 20 |
| `startupSymbols` | `[]` |

## Zone detection

- Swing detection uses **closed candles only** from cache
- Current price uses latest candle (including the forming bar)
- `swingRight` = pivot confirmation delay (not future leakage)
- Computed on request, not on every WS tick
- Pipeline: swing → ATR-tolerance cluster → multi-factor score → distance/strength filter

## Scripts

| Script | Description |
|---|---|
| `npm run dev` | Watch mode (tsx) |
| `npm start` | Run service |
| `npm run build` | Compile to `dist/` |
| `npm run typecheck` | `tsc --noEmit` |
