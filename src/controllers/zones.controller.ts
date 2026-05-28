import type { Request, Response } from "express";
import type { MarketConfig } from "../config/marketConfig.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import {
  detectMultiTimeframeZones,
  detectZonesFromCache,
  MIN_CANDLES_FOR_ZONES,
  validateDetectRequest,
} from "../services/zones/multiTimeframeZones.js";
import type { DetectZonesRequest } from "../types/zones.js";
import { filterClosedCandles, type TimeframeCandles } from "../types/candles.js";
import { mergeOptions } from "../utils/normalize.js";
import {
  isAllowedTimeframe,
  isValidSymbol,
  normalizeSymbol,
  parseTimeframesQuery,
  sendError,
} from "../utils/validation.js";

export function createZonesController(
  manager: MarketDataManager,
  config: MarketConfig
) {
  return {
    detectManual(req: Request, res: Response): void {
      const validationError = validateDetectRequest(req.body);
      if (validationError) {
        sendError(res, 400, validationError.message);
        return;
      }

      const body = req.body as DetectZonesRequest;
      const options = mergeOptions(body.options);

      try {
        const result = detectMultiTimeframeZones(
          body.symbol,
          body.timeframes,
          options
        );
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to detect zones";
        sendError(res, 500, message);
      }
    },

    detectFromCache(req: Request, res: Response): void {
      const symbol = normalizeSymbol(req.params.symbol);

      if (!isValidSymbol(symbol)) {
        sendError(res, 400, `Invalid symbol: ${symbol}`);
        return;
      }

      if (!manager.hasSymbol(symbol)) {
        sendError(res, 404, `Symbol ${symbol} is not monitored`);
        return;
      }

      const symbolInfo = manager.getSymbol(symbol);
      const fallbackTfs = symbolInfo?.timeframes ?? config.defaultTimeframes;
      const requestedTfs = parseTimeframesQuery(
        req.query.timeframes as string | undefined,
        fallbackTfs
      );

      for (const tf of requestedTfs) {
        if (!isAllowedTimeframe(tf)) {
          sendError(res, 400, `Invalid timeframe: ${tf}`);
          return;
        }
      }

      const currentPrice = manager.getCurrentPrice(symbol);
      if (currentPrice === null) {
        sendError(res, 404, `No price available for ${symbol}`);
        return;
      }

      const closedByTf: TimeframeCandles = {};
      const timeframesUsed: string[] = [];

      for (const tf of requestedTfs) {
        const closed = filterClosedCandles(
          manager.getCandles(symbol, tf, { closedOnly: true })
        );
        if (closed.length < MIN_CANDLES_FOR_ZONES) {
          sendError(
            res,
            400,
            `Not enough candles for ${symbol} ${tf}`,
            {
              required: MIN_CANDLES_FOR_ZONES,
              got: closed.length,
            }
          );
          return;
        }
        closedByTf[tf] = closed;
        timeframesUsed.push(tf);
      }

      if (timeframesUsed.length === 0) {
        sendError(res, 400, "No valid timeframes to analyze");
        return;
      }

      const options = mergeOptions();

      try {
        const result = detectZonesFromCache(
          symbol,
          closedByTf,
          options,
          currentPrice,
          timeframesUsed
        );
        res.json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to detect zones";
        sendError(res, 500, message);
      }
    },
  };
}
