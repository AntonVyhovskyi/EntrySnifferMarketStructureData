# REST API Reference

Base URL: `http://localhost:8081`
Content-Type: `application/json`
Auth: none (intended for local / private network)

All responses are JSON. All timestamps are Unix epoch in **milliseconds (UTC)**.

---

## Conventions

### Symbols

- Uppercase letters/digits, e.g. `BTCUSDT`, `SOLUSDT`, `LTCUSDT`
- Service uppercases user input automatically
- Validation regex: `^[A-Z0-9]+$`, min length 5

### Timeframes

Allowed values: `1m`, `3m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d`

### Candle object

```json
{
  "ts": 1779691200000,
  "open": 86.20,
  "high": 86.28,
  "low": 86.13,
  "close": 86.24,
  "volume": 12019.32,
  "isClosed": true
}
```

| Field | Type | Notes |
|---|---|---|
| `ts` | number | Open time, ms epoch |
| `open` `high` `low` `close` | number | OHLC prices |
| `volume` | number | Base asset volume |
| `isClosed` | boolean | `false` for the currently-forming bar received via WS |

### Error format

Every 4xx / 5xx response uses this shape:

```json
{
  "error": true,
  "message": "Symbol BTCUSDT is not monitored",
  "details": { "symbol": "BTCUSDT" }
}
```

### Common status codes

| Status | Meaning |
|---|---|
| 200 | OK |
| 201 | Created (POST /symbols) |
| 400 | Bad input — invalid symbol, timeframe, missing field, etc. |
| 404 | Symbol not monitored / no data |
| 409 | Symbol already added |
| 500 | Internal error |

---

## 1. Health

### `GET /health`

Service health and cache size.

**200 OK**

```json
{
  "ok": true,
  "port": 8081,
  "activeSymbols": 2,
  "config": {
    "defaultTimeframes": ["1m", "5m", "15m", "1h"],
    "historyLimit": 1000,
    "maxCandlesPerTimeframe": 2000
  },
  "cacheStatus": {
    "SOLUSDT": { "1m": 1000, "5m": 1000, "15m": 1000, "1h": 1000 },
    "BTCUSDT": { "1m": 1000, "5m": 1000, "15m": 1000, "1h": 1000 }
  }
}
```

---

## 2. Symbols

### `GET /symbols`

List all currently monitored symbols.

**200 OK**

```json
{
  "symbols": [
    {
      "symbol": "SOLUSDT",
      "status": "running",
      "timeframes": ["1m", "5m", "15m", "1h"],
      "latestPrice": 86.28,
      "loadedCandles": { "1m": 1000, "5m": 1000, "15m": 1000, "1h": 1000 },
      "ws": { "1m": "open", "5m": "open", "15m": "open", "1h": "open" }
    }
  ]
}
```

| Field | Type |
|---|---|
| `status` | `"loading"` · `"running"` · `"error"` · `"stopping"` |
| `ws[tf]` | `"connecting"` · `"open"` · `"closed"` · `"error"` |
| `latestPrice` | number or null |

---

### `GET /symbols/:symbol`

Get status of a single monitored symbol.

**Path params**

| Param | Description |
|---|---|
| `symbol` | e.g. `BTCUSDT` |

**200 OK** — same shape as one entry from `GET /symbols`.

**404** if symbol is not monitored.

---

### `POST /symbols`

Add a symbol: loads `historyLimit` candles per timeframe via REST and starts a WebSocket per timeframe.

**Body**

```json
{
  "symbol": "BTCUSDT",
  "timeframes": ["1m", "5m", "15m", "1h"]
}
```

| Field | Required | Default |
|---|---|---|
| `symbol` | yes | — |
| `timeframes` | no | `defaultTimeframes` from config |

**201 Created** — returns the new symbol status.

**Errors**

| Status | When |
|---|---|
| 400 | Invalid symbol / invalid timeframe / over `maxActiveSymbols` |
| 409 | Symbol already monitored |
| 500 | Binance REST error during history load |

---

### `DELETE /symbols/:symbol`

Stop WebSockets, clear the candle cache and remove the symbol.

**200 OK**

```json
{ "ok": true, "symbol": "BTCUSDT", "message": "Symbol removed" }
```

**404** if symbol is not monitored.

---

### `POST /symbols/:symbol/reload`

Stop WS, drop cache, reload history, restart WS.

**200 OK** — returns the new symbol status (same shape as `GET /symbols/:symbol`).

**404** if symbol is not monitored.

---

## 3. Candles

### `GET /candles/:symbol/:timeframe`

Cached candles for a symbol/timeframe.

**Query params**

| Param | Type | Default | Notes |
|---|---|---|---|
| `limit` | int | all | Max `maxCandlesPerTimeframe` (2000) |
| `closedOnly` | bool | false | `true` to drop the forming bar |

**200 OK**

```json
{
  "symbol": "SOLUSDT",
  "timeframe": "1m",
  "count": 10,
  "candles": [
    { "ts": 1779691200000, "open": 86.2, "high": 86.28, "low": 86.13, "close": 86.24, "volume": 12019.32, "isClosed": true }
  ]
}
```

**Errors**

| Status | When |
|---|---|
| 400 | Invalid symbol/timeframe, `limit` out of range |
| 404 | Symbol not monitored or empty cache |

---

## 4. Zones

### `GET /zones/:symbol`

Top zones from cache (legacy flat list, max 20).

**Query params**

| Param | Type | Default | Notes |
|---|---|---|---|
| `timeframes` | csv string | symbol's active TFs | e.g. `5m,15m,1h` |

**200 OK**

```json
{
  "symbol": "SOLUSDT",
  "currentPrice": 86.28,
  "source": "cache",
  "timeframesUsed": ["5m", "15m", "1h"],
  "zones": [
    {
      "id": "support_1h_8576_8607",
      "type": "support",
      "timeframe": "1h",
      "min": 85.76,
      "max": 86.07,
      "mid": 85.91,
      "touches": 4,
      "lastTouchTs": 1779154800000,
      "strength": 0.87,
      "distancePct": 1.40,
      "volumeScore": 0.50,
      "freshnessScore": 0.73,
      "touchScore": 0.50,
      "reason": "4 touches, recent reaction, 1h timeframe, very close to current price"
    }
  ]
}
```

### `ScoredZone` fields

| Field | Type | Description |
|---|---|---|
| `id` | string | `${type}_${tf}_${minKey}_${maxKey}` |
| `type` | `"support"` · `"resistance"` | |
| `timeframe` | string | TF this zone was detected on |
| `min` `max` `mid` | number | Price band |
| `touches` | int | Number of swing pivots in cluster |
| `lastTouchTs` | number | ms epoch |
| `strength` | 0…1 | Composite score |
| `distancePct` | number | % distance from current price |
| `volumeScore` `freshnessScore` `touchScore` | 0…1 | Sub-scores |
| `reason` | string | Human-readable explanation |

---

### `POST /zones/detect`

Detect zones from candles provided in the request body — useful for offline analysis or testing without cache.

**Body**

```json
{
  "symbol": "SOLUSDT",
  "timeframes": {
    "1m":  [ { "ts": 0, "open": 0, "high": 0, "low": 0, "close": 0, "volume": 0 } ],
    "5m":  [],
    "15m": [],
    "1h":  []
  },
  "options": {
    "swingLeft": 3,
    "swingRight": 3,
    "atrPeriod": 14,
    "zoneAtrMultiplier": 0.5,
    "minTouches": 2,
    "maxDistancePct": 8,
    "maxZoneWidthAtr": 1.5
  }
}
```

| Option | Default | Notes |
|---|---|---|
| `swingLeft` `swingRight` | 3, 3 | Pivot confirmation N candles each side |
| `atrPeriod` | 14 | Wilder ATR |
| `zoneAtrMultiplier` | 0.5 | Cluster tolerance = `ATR × multiplier` |
| `minTouches` | 2 | Drop clusters with fewer touches |
| `maxDistancePct` | 8 | Drop zones farther than N% from price |
| `maxZoneWidthAtr` | 1.5 | Drop zones wider than N × ATR |

Each timeframe must contain ≥ **50** valid candles (`high >= low`, finite numbers).

**200 OK** — same shape as `GET /zones/:symbol` minus `source` / `timeframesUsed`.

**400** with descriptive message on validation failure.

---

## 5. Snapshot

### `GET /snapshot/:symbol`

Per-timeframe market metrics: trend, ATR, RSI, EMA, structure, day range.

**200 OK**

```json
{
  "symbol": "BTCUSDT",
  "currentPrice": 77361,
  "generatedAt": 1779699134044,
  "perTimeframe": {
    "1h": {
      "trend": "sideways",
      "atr": { "value": 355.11, "pct": 0.46 },
      "rsi": 60.46,
      "ema": {
        "ema20": 77006.0,
        "ema50": 76739.7,
        "ema200": 77220.1,
        "alignment": "sideways"
      },
      "structure": "HH-LL",
      "lastClose": 77353.2,
      "changePct": -0.03
    }
  },
  "dayRange": { "high": 77677.6, "low": 76056, "positionPct": 80.48 }
}
```

| Field | Notes |
|---|---|
| `trend` / `ema.alignment` | `bullish` · `bearish` · `sideways` · `unknown` |
| `atr.value` | Absolute ATR in price |
| `atr.pct` | ATR as % of last close |
| `structure` | `HH-HL` uptrend · `LH-LL` downtrend · mixed (e.g. `HH-LL`) |
| `dayRange.positionPct` | 0 = at day low, 100 = at day high |

---

## 6. Nearest zones

### `GET /nearest/:symbol`

Fastest "what's right next to me" view. 3 supports below + 3 resistances above, sorted by distance.

**200 OK**

```json
{
  "symbol": "BTCUSDT",
  "currentPrice": 77361,
  "atrReference": 355.11,
  "support":   [ { "tf": "1h", "mid": 77255.35, "distancePct": 0.14, "distanceAtr": 0.30, "strength": 1.00, "touches": 11 } ],
  "resistance": [ { "tf": "5m", "mid": 77715,    "distancePct": 0.46, "distanceAtr": 1.00, "strength": 0.81, "touches": 8 } ]
}
```

`atrReference` is 1h ATR (or 15m if 1h unavailable). `distanceAtr = |mid − price| / atrReference`.

---

## 7. Levels (full S/R map)

### `GET /levels/:symbol`

All filtered zones split into `support` and `resistance`. Wider default range than `/nearest`. Use this when the agent needs to see strong far zones for targets.

**Query params**

| Param | Type | Default | Notes |
|---|---|---|---|
| `maxDistancePct` | number | **15** | Wider than `/zones` default (8) |
| `minStrength` | 0…1 | 0 | Drop weaker zones |
| `timeframes` | csv | symbol's active TFs | `15m,1h` to remove noise |

**200 OK**

```json
{
  "symbol": "BTCUSDT",
  "currentPrice": 77526.5,
  "atrReference": 343.04,
  "support":    [ /* sorted from closest-below-price downward */ ],
  "resistance": [ /* sorted from closest-above-price upward */ ],
  "summary": {
    "totalSupport": 18,
    "totalResistance": 8,
    "nearestSupport":    { "...": "..." },
    "nearestResistance": { "...": "..." },
    "strongestSupport":  { "...": "..." },
    "strongestResistance": { "...": "..." }
  },
  "params": {
    "maxDistancePct": 15,
    "minStrength": 0,
    "timeframes": ["1m", "5m", "15m", "1h"]
  }
}
```

Each entry in `support` / `resistance` is a `LevelEntry`:

```json
{
  "id": "support_1h_7710000_7741070",
  "type": "support",
  "timeframe": "1h",
  "mid": 77255.35,
  "min": 77100,
  "max": 77410.7,
  "distancePct": 0.35,
  "distanceAtr": 0.79,
  "strength": 1.0,
  "touches": 11,
  "lastTouchTs": 1779411600000,
  "reason": "11 touches, recent reaction, 1h timeframe, very close to current price"
}
```

---

## 8. Context (aggregated for AI agent)

### `GET /context/:symbol`

One-shot market context: snapshot + levels + nearest + recent candles. Designed to be dropped directly into an LLM prompt.

**Query params**

| Param | Type | Default | Notes |
|---|---|---|---|
| `recentTf` | string | `15m` | TF to attach raw candles for |
| `recentCount` | int | 20 | Candle count |
| `maxDistancePct` | number | 15 | Forwarded to levels |
| `minStrength` | 0…1 | 0 | Forwarded to levels |
| `maxZones` | int | 50 | Hard cap on returned zones |

**200 OK**

```json
{
  "symbol": "BTCUSDT",
  "currentPrice": 77526.5,
  "generatedAt": 1779699134044,
  "snapshot":   { "...": "see /snapshot" },
  "levels":     { "...": "see /levels" },
  "nearest":    { "...": "see /nearest" },
  "recentCandles": {
    "15m": [ /* last 20 closed+forming candles */ ]
  }
}
```

Typical size: ~14 KB JSON → ~4–5K LLM tokens.

---

## 9. Market background (global context)

### `GET /market-background`

Returns the latest market-background snapshot from **cache only** (no external API call).

If cache is filled:

```json
{
  "status": "ok",
  "source": "cache",
  "generatedAt": 1770000000000,
  "cacheAgeMs": 45000,
  "primaryTimeframe": "1h",
  "dataQuality": {
    "crypto": "ok",
    "macro": "mock",
    "warnings": []
  },
  "summary": {
    "globalBias": "crypto_risk_off",
    "cryptoBias": "bearish",
    "macroBias": "unknown",
    "riskLevel": "high",
    "confidence": 61,
    "confidenceBreakdown": {
      "cryptoConfidence": 84,
      "macroConfidence": 20,
      "structureConfidence": 73,
      "dataQualityPenalty": 18
    },
    "explanation": [
      "Macro confirmation unavailable or mocked — global bias reflects crypto regime only."
    ]
  },
  "assets": {
    "BTCUSDT": {
      "quote": {
        "symbol": "BTCUSDT",
        "price": 75900,
        "dataSource": "binance_futures",
        "isStale": false
      },
      "dataReliability": {
        "provider": "binance_futures",
        "isRealData": true,
        "isStale": false,
        "candleCount": 500,
        "lastCandleTs": 1770000000000,
        "warnings": []
      }
    }
  },
  "providerStatuses": {
    "binance": "ok",
    "macro": "mock"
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

### `POST /market-background/refresh`

Force-fetches fresh data via REST/API providers, recomputes analysis, updates cache, and returns fresh flat payload.

**Query params**

| Param | Type | Default | Notes |
|---|---|---|---|
| `symbols` | csv | all supported | Example: `BTCUSDT,ETHUSDT,SP500` |
| `tf` | string | `1h` | `5m`, `15m`, `1h`, `4h`, `1d` |
| `full` | bool | `false` | Attach per-timeframe analysis blocks |

On full failure:
- `status: "error"`
- `summary: null`
- `message` with reason

### `GET /market-background/health`

```json
{
  "status": "ok",
  "cache": {
    "hasData": false,
    "generatedAt": null,
    "cacheAgeMs": null
  },
  "providers": {
    "binance": "ok",
    "macro": "mock"
  },
  "supportedSymbols": ["BTCUSDT", "ETHUSDT", "XAUUSD", "WTI", "EURUSD", "SP500"]
}
```

---

## Curl examples

### Windows (PowerShell)

```bat
curl.exe http://localhost:8081/health

curl.exe -X POST http://localhost:8081/symbols ^
  -H "Content-Type: application/json" ^
  -d "{\"symbol\":\"BTCUSDT\",\"timeframes\":[\"1m\",\"5m\",\"15m\",\"1h\"]}"

curl.exe http://localhost:8081/symbols
curl.exe http://localhost:8081/symbols/BTCUSDT

curl.exe "http://localhost:8081/candles/BTCUSDT/1m?limit=100&closedOnly=true"

curl.exe "http://localhost:8081/zones/BTCUSDT?timeframes=5m,15m,1h"
curl.exe "http://localhost:8081/levels/BTCUSDT?maxDistancePct=15&minStrength=0.5"
curl.exe "http://localhost:8081/nearest/BTCUSDT"
curl.exe "http://localhost:8081/snapshot/BTCUSDT"
curl.exe "http://localhost:8081/context/BTCUSDT"
curl.exe "http://localhost:8081/market-background"
curl.exe -X POST "http://localhost:8081/market-background/refresh?tf=1h"
curl.exe "http://localhost:8081/market-background/health"

curl.exe -X POST http://localhost:8081/symbols/BTCUSDT/reload
curl.exe -X DELETE http://localhost:8081/symbols/BTCUSDT
```

### bash / Linux / macOS

```bash
curl http://localhost:8081/health

curl -X POST http://localhost:8081/symbols \
  -H "Content-Type: application/json" \
  -d '{"symbol":"BTCUSDT","timeframes":["1m","5m","15m","1h"]}'

curl "http://localhost:8081/levels/BTCUSDT?maxDistancePct=15"
curl "http://localhost:8081/context/BTCUSDT?recentTf=15m&recentCount=20"
curl "http://localhost:8081/market-background"
curl -X POST "http://localhost:8081/market-background/refresh?tf=1h"
curl "http://localhost:8081/market-background/health"
```

---

## Endpoint quick reference

| Method | Path | Purpose | Typical use |
|---|---|---|---|
| GET | `/health` | Service status, cache sizes | Liveness check |
| GET | `/symbols` | List active symbols | Discover what's loaded |
| POST | `/symbols` | Add symbol | Start tracking |
| GET | `/symbols/:symbol` | Single symbol status | Check WS health |
| DELETE | `/symbols/:symbol` | Stop tracking | Free resources |
| POST | `/symbols/:symbol/reload` | Reload history + WS | After WS outage |
| GET | `/candles/:symbol/:timeframe` | Raw OHLCV | Custom downstream analysis |
| GET | `/zones/:symbol` | Top 20 zones (flat) | Backward-compat |
| POST | `/zones/detect` | Zones from body | Offline / unit test |
| GET | `/snapshot/:symbol` | Trend + ATR + RSI + EMA | Quick market read |
| GET | `/nearest/:symbol` | 3 + 3 closest zones | "What's right next to price" |
| GET | `/levels/:symbol` | Full S/R map | Find entries + targets |
| GET | `/context/:symbol` | Full aggregate | Feed AI agent (raw) |
| GET | `/marketStructure/:symbol` | Structure + diagnostics for one TF | Debug / inspect BOS / CHOCH |
| GET | `/agentContext/:symbol` | One-call AI context with summary | Primary endpoint for AI agent |
| GET | `/market-background` | Cached global background | Cache-only risk context |
| POST | `/market-background/refresh` | Refresh global background | Pull providers + recompute + update cache |
| GET | `/market-background/health` | Background cache/provider health | Readiness and provider mode |

---

## 13. Agent context (one-call AI input)

### `GET /agentContext/:symbol`

Returns a single, compact JSON object designed to be dropped into an AI
agent's prompt. Combines snapshot (with `marketStructure` per TF),
support / resistance levels, nearest zones, recent candles, and a
high-level `agentSummary` (direction / confidence / risk / reasons).

This endpoint is a **data / context endpoint only** — it does not
produce entries, stop losses, targets, or trade signals.

**Query params**

| Param | Default | Range | Effect |
|---|---|---|---|
| `tfSet` | `default` | `default \| scalping \| swing` | TF selection: default=1m,5m,15m,1h · scalping=1m,5m,15m · swing=15m,1h,4h |
| `recentTf` | `15m` | allowed timeframe | Which TF to include in `recentCandles` |
| `recentCount` | `30` | 1..100 | Number of recent candles to include |
| `maxDistancePct` | `15` | (0..50] | Zone filter — % distance from price |
| `minStrength` | `0` | 0..1 | Zone filter — minimum `strength` |
| `includeDiagnostics` | `false` | boolean | Attach per-TF MarketStructure `diagnostics` |

**Status codes**

| Status | Cause |
|---|---|
| 200 | OK |
| 400 | Invalid symbol / tfSet / recentTf / numeric range |
| 404 | Symbol not monitored OR no current price |

**Example**

```http
GET /agentContext/SOLUSDT
```

**Response (trimmed)**

```jsonc
{
  "symbol": "SOLUSDT",
  "generatedAt": 1779788045538,
  "currentPrice": 84.55,
  "meta": {
    "source": "binance_futures",
    "service": "market-data-service",
    "purpose": "entrysniffer_ai_context",
    "timeframes": ["1m", "5m", "15m", "1h"],
    "dataStatus": "ok",          // ok | partial | insufficient
    "warnings": []
  },
  "marketData": {
    "latestPrice": 84.55,
    "dayRange": { "high": 86.35, "low": 83.78, "positionPct": 29.96 }
  },
  "multiTimeframeSnapshot": {
    "1h":  { "trend":"bearish", "atr":{"value":0.528,"pct":0.62}, "rsi":42.9, "ema":{...}, "structure":"LH-LL",
             "marketStructure": { "direction":"bearish","score":54,"confidence":62, "...": "..." },
             "lastClose":84.53, "changePct":0.15 },
    "15m": { "...": "..." },
    "5m":  { "...": "..." },
    "1m":  { "...": "..." }
  },
  "supportResistance": {
    "nearest": {
      "support":   [ { "mid":84.545, "distancePct":0.006, "distanceAtr":0.009, "strength":0.46, "touches":2 } ],
      "resistance":[ { "mid":84.56,  "distancePct":0.012, "distanceAtr":0.019, "strength":0.50, "touches":4 } ]
    },
    "levels": {
      "support":    [/* all support entries, sorted from closest-below downward */],
      "resistance": [/* all resistance entries, sorted from closest-above upward */],
      "summary": {
        "totalSupport": 9,
        "totalResistance": 22,
        "nearestSupport":    {/* ... */},
        "nearestResistance": {/* ... */},
        "strongestSupport":  {/* ... */},
        "strongestResistance":{/* ... */}
      }
    }
  },
  "recentCandles": {
    "15m": [/* last N candles */]
  },
  "agentSummary": {
    "direction": "mixed",        // long | short | neutral | mixed
    "confidence": 40,            // 0..100
    "risk": "high",              // low | medium | high
    "mainReasons": [
      "1h structure bearish",
      "15m at EMA20/50",
      "nearest support 0.01 ATR below",
      "nearest resistance 0.02 ATR above",
      "market is mixed on 15m"
    ],
    "riskFlags": ["mixed_structure"],
    "missingData": [
      "funding_not_available",
      "open_interest_not_available",
      "liquidations_not_available",
      "orderbook_not_available"
    ]
  },

  "entryContext": {
    "marketState": {
      "phase": "trend",          // trend | pullback | range | compression | breakout | transition
      "direction": "short",      // long | short | neutral
      "quality": 53              // HTF marketStructure.score
    },
    "zoneContext": {
      "isInsideSupport": false,
      "isInsideResistance": false,
      "nearestStrongSupport":    { "mid": 83.465, "strength": 0.98, "distanceAtr": 1.72, "...": "..." },
      "nearestStrongResistance": { "mid": 88.075, "strength": 1.0,  "distanceAtr": 6.94, "...": "..." },
      "supportDistanceAtr": 1.719,
      "resistanceDistanceAtr": 6.942,
      "zoneCompression": false   // supportDistanceAtr + resistanceDistanceAtr < 1
    },
    "structureLevels": {
      "bullishBreakLevel": 84.93,  // = lastSwingHigh
      "bearishBreakLevel": 83.78,  // = lastSwingLow
      "longInvalidation": 83.78,   // long thesis fails if price closes below
      "shortInvalidation": 84.93,  // short thesis fails if price closes above
      "lastSwingHigh": 84.93,
      "lastSwingLow": 83.78,
      "prevSwingHigh": 86.49,
      "prevSwingLow": 85.62
    },
    "retestAreas": {
      "longRetestZone":  null,                     // direction-aware (null for shorts)
      "shortRetestZone": { "low": 84.79, "high": 88.075, "mid": 86.43 },
      "atrWidth": 0.266            // 0.5 × HTF ATR — minimum band width
    },
    "entryConditions": {
      "long": [
        "HTF flips bullish (HH_HL on 15m or higher)",
        "15m reclaims EMA20",
        "1m bullish BOS",
        "riskReward >= 2"
      ],
      "short": [
        "15m rejects EMA20",
        "price rallies into resistance",
        "1m bearish BOS",
        "riskReward >= 2"
      ]
    },
    "targetCandidates": {
      "tp1": { "mid": 84.045, "strength": 0.48, "...": "..." },   // nearest (direction-aware)
      "tp2": { "mid": 83.85,  "strength": 0.46, "...": "..." },   // next
      "tp3": { "mid": 83.465, "strength": 0.98, "...": "..." },   // strongest (direction-aware)
      "resistanceTargets": [/* all resistance LevelEntries */],
      "supportTargets":    [/* all support LevelEntries */]
    },
    "riskModel": {
      "estimatedRiskReward": 0.609,             // tp1 distance / invalidation distance
      "volatilityRisk": "medium",               // ATR%: <0.5 low, 0.5–1.5 medium, >1.5 high
      "distanceToInvalidationAtr": 1.033,
      "distanceToTargetAtr": 0.629
    }
  }
}
```

**entryContext semantics**

| Block | Purpose |
|---|---|
| `marketState` | One-glance phase classification + direction + quality score (from HTF MarketStructure). |
| `zoneContext` | Is the agent currently inside a support / resistance band? How far are the strongest zones in ATR units? Is price squeezed between zones? |
| `structureLevels` | Reused HTF swings — gives the agent fixed break / invalidation prices, no recalculation. |
| `retestAreas` | The band between EMA20 and the nearest strong zone, where a healthy retest can occur. Width padded to ≥ 0.5 × HTF ATR. |
| `entryConditions` | Plain English checklist of what would make the agent become interested in a long / short. **Not** "buy now" — these are pre-conditions to evaluate. |
| `targetCandidates` | Direction-aware `tp1` / `tp2` / `tp3` (nearest, next, strongest) + full per-side lists so the agent can pick. |
| `riskModel` | Estimated R:R for the dominant direction, volatility bucket, and the raw ATR distances behind it. |

**Phase rules**

| Phase | Trigger |
|---|---|
| `breakout` | HTF `bos.active && bos.confirmed` |
| `range` | HTF `range.active` |
| `compression` | HTF `trendState === "compression"` |
| `pullback` | HTF trend (HH_HL / LH_LL) intact but price on the wrong side of EMA20 |
| `trend` | HTF trend intact + price aligned with EMA20 |
| `transition` | Anything else |

**Important — entryContext does NOT**

- Issue BUY / SELL / EXECUTE.
- Compute hard stop-losses or fixed take-profit prices for execution.
- Create or hold positions.
- Build scenarios / playbooks.

It hands the agent the building blocks ("here are the levels, here are the conditions, here is the implied RR") so the agent can decide whether and when to plan an entry.

**agentSummary semantics**

| Field | Meaning |
|---|---|
| `direction` | `long` — bullish HTF + price above EMA20/50 + nearest support closer than nearest resistance. `short` — bearish mirror. `mixed` — conflicting non-range directions across TFs. `neutral` — everything range / no clear bias. |
| `confidence` | 0..100 — average of `marketStructure.confidence` on 5m/15m/1h, minus 15 if mixed, minus 10 if any `range_market`, minus 15 if `dataStatus=partial` (30 if `insufficient`). |
| `risk` | Heuristic: `high` ≥ 3 warning points · `medium` 1–2 · `low` 0. Points come from mixed direction, `mixed_structure`, `overextended`, `weak_break`, `late_entry`, `range_market`, and direction-vs-zone conflicts (`long` near resistance / `short` near support). |
| `mainReasons` | 3–6 short human-readable strings. **Not** a recommendation, just an explanation of what the agent should consider. |
| `riskFlags` | Deduplicated union of all per-TF `marketStructure.riskFlags`. |
| `missingData` | Fixed list of features this service does NOT yet provide (funding, OI, liquidations, orderbook). The agent should not ask for them. |

**Important — what this endpoint is NOT**

- **Not** a trade signal. There is no buy / sell.
- **Not** an entry / stop / target generator.
- **Not** a scenario engine.

It is purely a structured context blob. Trading decisions remain in the
agent.

---

## Recommended agent usage

For an AI trading agent looking for entry points on `SYMBOL`:

1. `POST /symbols` once (or on startup) with the symbols of interest.
2. On each decision tick, call `GET /agentContext/:symbol` — single roundtrip, single payload.
3. Optionally drill down with `GET /marketStructure/:symbol?tf=1h` for BOS / CHOCH diagnostics, or `GET /candles/...` for raw OHLCV.

Do **not** poll on every WS tick — zones are computed on request, but the calculation is non-trivial; a 30–60s cadence in the agent is enough. The internal 5 s TTL cache on `marketStructure` keeps repeated calls within the same candle close to free.
