import type { Request, Response } from "express";
import {
  isBackgroundSymbol,
  SUPPORTED_BACKGROUND_SYMBOLS,
  type BackgroundSymbol,
} from "../config/marketBackgroundConfig.js";
import { marketBackgroundService } from "../services/marketBackground/marketBackgroundService.js";
import { logger } from "../utils/logger.js";
import { sendError } from "../utils/validation.js";

const ALLOWED_TF = new Set(["5m", "15m", "1h", "4h", "1d"]);

function parseSymbols(raw: unknown): BackgroundSymbol[] | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const parts = String(raw)
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  if (parts.length === 0) return null;

  for (const sym of parts) {
    if (!isBackgroundSymbol(sym)) {
      return null;
    }
  }
  return parts as BackgroundSymbol[];
}

function parseBool(raw: unknown): boolean {
  if (raw === undefined || raw === null) return false;
  return /^(1|true|yes|on)$/i.test(String(raw).trim());
}

export function createMarketBackgroundController() {
  return {
    get(_req: Request, res: Response): void {
      const result = marketBackgroundService.getFromCache();
      if (result.status === "empty_cache") {
        logger.info("market-background GET empty cache");
        res.status(200).json(result);
        return;
      }
      logger.info("market-background GET cache hit");
      res.json(result);
    },

    async refresh(req: Request, res: Response): Promise<void> {
      logger.info("market-background POST refresh started");
      const symbols = parseSymbols(req.query.symbols);
      if (req.query.symbols !== undefined && symbols === null) {
        sendError(
          res,
          400,
          `Invalid symbols. Supported: ${SUPPORTED_BACKGROUND_SYMBOLS.join(", ")}`
        );
        return;
      }

      const tfRaw = req.query.tf;
      const timeframe =
        tfRaw !== undefined ? String(tfRaw).trim() : undefined;
      if (timeframe !== undefined && !ALLOWED_TF.has(timeframe)) {
        sendError(res, 400, "Invalid tf. Allowed: 5m, 15m, 1h, 4h, 1d");
        return;
      }

      const full = parseBool(req.query.full);

      try {
        const result = await marketBackgroundService.refreshMarketBackground({
          symbols: symbols ?? undefined,
          timeframe,
          full,
        });
        logger.info("market-background POST refresh completed", {
          status: result.status,
          generatedAt: result.generatedAt,
        });
        res.json(result);
      } catch (err) {
        logger.error("market-background POST refresh failed", {
          error: err instanceof Error ? err.message : String(err),
        });
        sendError(
          res,
          500,
          err instanceof Error ? err.message : "Refresh failed"
        );
      }
    },

    health(_req: Request, res: Response): void {
      res.json(marketBackgroundService.getHealth());
    },
  };
}
