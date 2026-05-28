import { Router } from "express";
import { createHealthHandler } from "../controllers/health.controller.js";
import type { MarketConfig } from "../config/marketConfig.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createHealthRouter(
  manager: MarketDataManager,
  config: MarketConfig
): Router {
  const router = Router();
  router.get("/", createHealthHandler(manager, config));
  return router;
}
