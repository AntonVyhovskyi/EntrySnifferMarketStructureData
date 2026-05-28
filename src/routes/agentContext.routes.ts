import { Router } from "express";
import { createAgentContextController } from "../controllers/agentContext.controller.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createAgentContextRouter(manager: MarketDataManager) {
  const router = Router();
  const ctrl = createAgentContextController(manager);
  router.get("/:symbol", ctrl.get);
  return router;
}
