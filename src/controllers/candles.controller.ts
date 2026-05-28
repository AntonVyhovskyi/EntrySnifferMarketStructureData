import type { Request, Response } from "express";
import type { MarketConfig } from "../config/marketConfig.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import {
  isAllowedTimeframe,
  isValidSymbol,
  normalizeSymbol,
  sendError,
} from "../utils/validation.js";

export function createCandlesController(
  manager: MarketDataManager,
  config: MarketConfig
) {
  return (req: Request, res: Response): void => {
    const symbol = normalizeSymbol(req.params.symbol);
    const timeframe = req.params.timeframe;

    if (!isValidSymbol(symbol)) {
      sendError(res, 400, `Invalid symbol: ${symbol}`);
      return;
    }

    if (!isAllowedTimeframe(timeframe)) {
      sendError(res, 400, `Invalid timeframe: ${timeframe}`);
      return;
    }

    if (!manager.hasSymbol(symbol)) {
      sendError(res, 404, `Symbol ${symbol} is not monitored`);
      return;
    }

    let limit: number | undefined;
    if (req.query.limit !== undefined) {
      limit = Number(req.query.limit);
      if (!Number.isFinite(limit) || limit < 1) {
        sendError(res, 400, "limit must be a positive number");
        return;
      }
      if (limit > config.maxCandlesPerTimeframe) {
        sendError(
          res,
          400,
          `limit cannot exceed ${config.maxCandlesPerTimeframe}`,
          { max: config.maxCandlesPerTimeframe }
        );
        return;
      }
    }

    const closedOnly =
      req.query.closedOnly === "true" || req.query.closedOnly === "1";

    const candles = manager.getCandles(symbol, timeframe, {
      limit,
      closedOnly,
    });

    if (candles.length === 0) {
      sendError(
        res,
        404,
        `No candles in cache for ${symbol} ${timeframe}. Wait for history load or check symbol status.`,
        { symbol, timeframe }
      );
      return;
    }

    res.json({
      symbol,
      timeframe,
      count: candles.length,
      candles,
    });
  };
}
