import type { Request, Response } from "express";
import { buildMarketContext } from "../services/marketSnapshot/contextBuilder.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import {
  isValidSymbol,
  normalizeSymbol,
  sendError,
} from "../utils/validation.js";

export function createContextController(manager: MarketDataManager) {
  return (req: Request, res: Response): void => {
    const symbol = normalizeSymbol(req.params.symbol);
    if (!isValidSymbol(symbol)) {
      sendError(res, 400, `Invalid symbol: ${symbol}`);
      return;
    }

    const recentTf =
      typeof req.query.recentTf === "string" ? req.query.recentTf : undefined;
    const numericQuery = (key: string): number | undefined => {
      const raw = req.query[key];
      if (typeof raw !== "string") return undefined;
      const n = Number(raw);
      return Number.isFinite(n) ? n : undefined;
    };

    try {
      const context = buildMarketContext(symbol, manager, {
        recentCandlesTimeframe: recentTf,
        recentCandlesCount: numericQuery("recentCount"),
        maxDistancePct: numericQuery("maxDistancePct"),
        minStrength: numericQuery("minStrength"),
        maxZones: numericQuery("maxZones"),
      });
      res.json(context);
    } catch (err) {
      const status =
        (err as Error & { statusCode?: number }).statusCode ?? 500;
      const message =
        err instanceof Error ? err.message : "Failed to build context";
      sendError(res, status, message);
    }
  };
}
