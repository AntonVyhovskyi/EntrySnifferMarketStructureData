import { Router } from "express";
import { createSnapshotController } from "../controllers/snapshot.controller.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createSnapshotRouter(manager: MarketDataManager): Router {
  const router = Router();
  router.get("/:symbol", createSnapshotController(manager).snapshot);
  return router;
}

export function createNearestRouter(manager: MarketDataManager): Router {
  const router = Router();
  router.get("/:symbol", createSnapshotController(manager).nearest);
  return router;
}
