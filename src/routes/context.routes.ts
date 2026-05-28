import { Router } from "express";
import { createContextController } from "../controllers/context.controller.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createContextRouter(manager: MarketDataManager): Router {
  const router = Router();
  router.get("/:symbol", createContextController(manager));
  return router;
}
