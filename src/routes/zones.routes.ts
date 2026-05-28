import { Router } from "express";
import { createZonesController } from "../controllers/zones.controller.js";
import type { MarketConfig } from "../config/marketConfig.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createZonesRouter(
  manager: MarketDataManager,
  config: MarketConfig
): Router {
  const router = Router();
  const ctrl = createZonesController(manager, config);

  router.post("/detect", ctrl.detectManual);
  router.get("/:symbol", ctrl.detectFromCache);

  return router;
}
