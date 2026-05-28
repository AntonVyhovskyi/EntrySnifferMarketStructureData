import type { Request, Response } from "express";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import { buildLevels } from "../services/marketSnapshot/levelsBuilder.js";
import {
  detectZonesFromCache,
  MIN_CANDLES_FOR_ZONES,
} from "../services/zones/multiTimeframeZones.js";
import { filterClosedCandles, type TimeframeCandles } from "../types/candles.js";
import { getLatestAtr } from "../utils/atr.js";
import { mergeOptions, round } from "../utils/normalize.js";
import {
  isAllowedTimeframe,
  isValidSymbol,
  normalizeSymbol,
  parseTimeframesQuery,
  sendError,
} from "../utils/validation.js";

const DEFAULT_MAX_DISTANCE_PCT = 15;
const DEFAULT_LEVELS_MAX = 50;

export function createLevelsController(manager: MarketDataManager) {
  return (req: Request, res: Response): void => {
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

    const requestedTfs = parseTimeframesQuery(
      req.query.timeframes as string | undefined,
      info.timeframes
    );

    for (const tf of requestedTfs) {
      if (!isAllowedTimeframe(tf)) {
        sendError(res, 400, `Invalid timeframe: ${tf}`);
        return;
      }
    }

    const maxDistancePctRaw = req.query.maxDistancePct;
    let maxDistancePct = DEFAULT_MAX_DISTANCE_PCT;
    if (typeof maxDistancePctRaw === "string") {
      const parsed = Number(maxDistancePctRaw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        sendError(res, 400, "maxDistancePct must be a positive number");
        return;
      }
      maxDistancePct = parsed;
    }

    const minStrengthRaw = req.query.minStrength;
    let minStrength = 0;
    if (typeof minStrengthRaw === "string") {
      const parsed = Number(minStrengthRaw);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        sendError(res, 400, "minStrength must be between 0 and 1");
        return;
      }
      minStrength = parsed;
    }

    const closedByTf: TimeframeCandles = {};
    for (const tf of requestedTfs) {
      const closed = filterClosedCandles(manager.getCandles(symbol, tf));
      if (closed.length >= MIN_CANDLES_FOR_ZONES) {
        closedByTf[tf] = closed;
      }
    }

    if (Object.keys(closedByTf).length === 0) {
      sendError(
        res,
        400,
        `Not enough candles for ${symbol}. Each TF needs ${MIN_CANDLES_FOR_ZONES}+ closed candles.`
      );
      return;
    }

    const options = mergeOptions({ maxDistancePct });

    const detection = detectZonesFromCache(
      symbol,
      closedByTf,
      options,
      currentPrice,
      Object.keys(closedByTf),
      DEFAULT_LEVELS_MAX
    );

    const series1h = manager.getCandles(symbol, "1h");
    const atrReference =
      series1h.length >= 15
        ? round(getLatestAtr(series1h, 14), 4)
        : null;

    const levels = buildLevels(
      symbol,
      detection.zones,
      currentPrice,
      atrReference,
      minStrength
    );

    res.json({
      ...levels,
      params: {
        maxDistancePct,
        minStrength,
        timeframes: Object.keys(closedByTf),
      },
    });
  };
}
