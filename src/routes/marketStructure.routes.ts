import { Router } from "express";
import { createMarketStructureController } from "../controllers/marketStructure.controller.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createMarketStructureRouter(manager: MarketDataManager) {
  const router = Router();
  const ctrl = createMarketStructureController(manager);
  router.get("/:symbol", ctrl.get);
  return router;
}
