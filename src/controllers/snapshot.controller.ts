import type { Request, Response } from "express";
import { buildMarketSnapshot } from "../services/marketSnapshot/snapshotBuilder.js";
import { extractNearestZones } from "../services/marketSnapshot/nearestZones.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import {
  detectZonesFromCache,
  MIN_CANDLES_FOR_ZONES,
} from "../services/zones/multiTimeframeZones.js";
import { filterClosedCandles, type TimeframeCandles, type Candle } from "../types/candles.js";
import { getLatestAtr } from "../utils/atr.js";
import { mergeOptions, round } from "../utils/normalize.js";
import {
  isValidSymbol,
  normalizeSymbol,
  sendError,
} from "../utils/validation.js";

export function createSnapshotController(manager: MarketDataManager) {
  return {
    snapshot(req: Request, res: Response): void {
      const symbol = normalizeSymbol(req.params.symbol);
      if (!isValidSymbol(symbol)) {
        sendError(res, 400, `Invalid symbol: ${symbol}`);
        return;
      }

      const info = manager.getSymbol(symbol);
      if (!info) {
        sendError(res, 404, `Symbol ${symbol} is not monitored`);
        return;
      }

      const currentPrice = manager.getCurrentPrice(symbol);
      if (currentPrice === null) {
        sendError(res, 404, `No price available for ${symbol}`);
        return;
      }

      const candlesByTf: Record<string, Candle[]> = {};
      for (const tf of info.timeframes) {
        candlesByTf[tf] = manager.getCandles(symbol, tf);
      }

      res.json(buildMarketSnapshot(symbol, candlesByTf, currentPrice));
    },

    nearest(req: Request, res: Response): void {
      const symbol = normalizeSymbol(req.params.symbol);
      if (!isValidSymbol(symbol)) {
        sendError(res, 400, `Invalid symbol: ${symbol}`);
        return;
      }

      const info = manager.getSymbol(symbol);
      if (!info) {
        sendError(res, 404, `Symbol ${symbol} is not monitored`);
        return;
      }

      const currentPrice = manager.getCurrentPrice(symbol);
      if (currentPrice === null) {
        sendError(res, 404, `No price available for ${symbol}`);
        return;
      }

      const closedByTf: TimeframeCandles = {};
      for (const tf of info.timeframes) {
        const closed = filterClosedCandles(manager.getCandles(symbol, tf));
        if (closed.length >= MIN_CANDLES_FOR_ZONES) closedByTf[tf] = closed;
      }

      if (Object.keys(closedByTf).length === 0) {
        sendError(res, 400, `Not enough candles for ${symbol} zones`);
        return;
      }

      const detection = detectZonesFromCache(
        symbol,
        closedByTf,
        mergeOptions(),
        currentPrice,
        Object.keys(closedByTf)
      );

      const series1h = manager.getCandles(symbol, "1h");
      const atrReference =
        series1h.length >= 15
          ? getLatestAtr(series1h, 14)
          : null;

      const nearest = extractNearestZones(
        detection.zones,
        currentPrice,
        atrReference,
        3
      );

      res.json({
        symbol,
        currentPrice,
        atrReference: atrReference !== null ? round(atrReference, 4) : null,
        support: nearest.support,
        resistance: nearest.resistance,
      });
    },
  };
}
