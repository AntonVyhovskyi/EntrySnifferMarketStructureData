# Market Data + S/R Zones Microservice

Standalone TypeScript service for Binance Futures OHLCV ingestion and support/resistance zone detection. JSON-only API for downstream AI trading agents — no LLM, signals, orders, database, or frontend.

## Features

- Historical klines via Binance Futures REST (`/fapi/v1/klines`)
- Live updates via Binance Futures kline WebSockets (per symbol + timeframe)
- In-memory candle cache with upsert and rolling trim
- Dynamic symbol add / remove / reload
- Multi-timeframe S/R zones (swing → cluster → score → filter)
- Market snapshot (EMA / RSI / ATR / structure / day range)
- Full S/R map (`/levels`) and aggregated agent context (`/context`)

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

Error format: `{ "error": true, "message": "...", "details": {} }`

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
