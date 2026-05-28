import { Router } from "express";
import { createCandlesController } from "../controllers/candles.controller.js";
import type { MarketConfig } from "../config/marketConfig.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createCandlesRouter(
  manager: MarketDataManager,
  config: MarketConfig
): Router {
  const router = Router();
  router.get(
    "/:symbol/:timeframe",
    createCandlesController(manager, config)
  );
  return router;
}
