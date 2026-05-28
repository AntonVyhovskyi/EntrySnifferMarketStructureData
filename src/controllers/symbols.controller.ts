import type { Request, Response } from "express";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import {
  isValidSymbol,
  normalizeSymbol,
  sendError,
  validateTimeframes,
} from "../utils/validation.js";
import { marketConfig } from "../config/marketConfig.js";

export function createSymbolsController(manager: MarketDataManager) {
  return {
    list(_req: Request, res: Response): void {
      res.json({ symbols: manager.getSymbols() });
    },

    getOne(req: Request, res: Response): void {
      const symbol = normalizeSymbol(req.params.symbol);
      const info = manager.getSymbol(symbol);
      if (!info) {
        sendError(res, 404, `Symbol ${symbol} is not monitored`);
        return;
      }
      res.json(info);
    },

    async add(req: Request, res: Response): Promise<void> {
      const body = req.body as { symbol?: string; timeframes?: string[] };

      if (!body?.symbol || typeof body.symbol !== "string") {
        sendError(res, 400, "symbol is required");
        return;
      }

      const symbol = normalizeSymbol(body.symbol);
      if (!isValidSymbol(symbol)) {
        sendError(res, 400, `Invalid symbol: ${symbol}`, {
          examples: ["BTCUSDT", "ETHUSDT", "SOLUSDT"],
        });
        return;
      }

      const tfResult = validateTimeframes(
        body.timeframes,
        marketConfig.defaultTimeframes
      );
      if (!tfResult.ok) {
        sendError(res, 400, tfResult.message);
        return;
      }

      try {
        const info = await manager.addSymbol(symbol, tfResult.timeframes);
        res.status(201).json(info);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to add symbol";
        const status =
          (err as Error & { statusCode?: number }).statusCode ?? 500;
        sendError(res, status, message);
      }
    },

    async remove(req: Request, res: Response): Promise<void> {
      const symbol = normalizeSymbol(req.params.symbol);
      try {
        await manager.removeSymbol(symbol);
        res.json({ ok: true, symbol, message: "Symbol removed" });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to remove symbol";
        const status =
          (err as Error & { statusCode?: number }).statusCode ?? 500;
        sendError(res, status, message);
      }
    },

    async reload(req: Request, res: Response): Promise<void> {
      const symbol = normalizeSymbol(req.params.symbol);
      try {
        const info = await manager.reloadSymbol(symbol);
        res.json(info);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Failed to reload symbol";
        const status =
          (err as Error & { statusCode?: number }).statusCode ?? 500;
        sendError(res, status, message);
      }
    },
  };
}
