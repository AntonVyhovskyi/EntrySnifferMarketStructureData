import type { Request, Response } from "express";
import { marketConfig } from "../config/marketConfig.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import { buildMarketStructureCached } from "../services/marketSnapshot/snapshotBuilder.js";
import { getLatestAtr } from "../utils/atr.js";
import { latestEma, latestRsi } from "../utils/indicators.js";
import {
  isAllowedTimeframe,
  isValidSymbol,
  normalizeSymbol,
  sendError,
} from "../utils/validation.js";

export function createMarketStructureController(manager: MarketDataManager) {
  return {
    get(req: Request, res: Response): void {
      if (!marketConfig.marketStructureEnabled) {
        sendError(res, 503, "Market structure module is disabled", {
          MARKET_STRUCTURE_ENABLED: false,
        });
        return;
      }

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

      const requestedTf = (req.query.tf as string | undefined)?.trim();
      const tf = requestedTf ?? info.timeframes[info.timeframes.length - 1];
      if (!tf || !isAllowedTimeframe(tf)) {
        sendError(res, 400, `Invalid timeframe: ${tf}`);
        return;
      }
      if (!info.timeframes.includes(tf)) {
        sendError(
          res,
          404,
          `Timeframe ${tf} is not monitored for ${symbol}`,
          { available: info.timeframes }
        );
        return;
      }

      const candles = manager.getCandles(symbol, tf);
      if (candles.length < 50) {
        sendError(
          res,
          400,
          `Not enough candles for ${symbol} ${tf} (have ${candles.length}, need 50)`
        );
        return;
      }

      const ema20 = latestEma(candles, 20);
      const ema50 = latestEma(candles, 50);
      const ema200 = latestEma(candles, 200);
      const rsi = latestRsi(candles, 14);
      const atr = candles.length >= 15 ? getLatestAtr(candles, 14) : null;

      const { marketStructure, diagnostics } = buildMarketStructureCached(
        symbol,
        tf,
        candles,
        { ema20, ema50, ema200, rsi, atr }
      );

      res.json({
        symbol,
        tf,
        marketStructure,
        diagnostics,
      });
    },
  };
}
