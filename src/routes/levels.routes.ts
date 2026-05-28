import { Router } from "express";
import { createLevelsController } from "../controllers/levels.controller.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createLevelsRouter(manager: MarketDataManager): Router {
  const router = Router();
  router.get("/:symbol", createLevelsController(manager));
  return router;
}
