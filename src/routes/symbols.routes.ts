import { Router } from "express";
import { createSymbolsController } from "../controllers/symbols.controller.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";

export function createSymbolsRouter(manager: MarketDataManager): Router {
  const router = Router();
  const ctrl = createSymbolsController(manager);

  router.get("/", ctrl.list);
  router.post("/", (req, res) => void ctrl.add(req, res));
  router.get("/:symbol", ctrl.getOne);
  router.delete("/:symbol", (req, res) => void ctrl.remove(req, res));
  router.post("/:symbol/reload", (req, res) => void ctrl.reload(req, res));

  return router;
}
