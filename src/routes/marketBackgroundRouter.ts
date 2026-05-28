import { Router } from "express";
import { createMarketBackgroundController } from "../controllers/marketBackgroundController.js";

export function createMarketBackgroundRouter() {
  const router = Router();
  const ctrl = createMarketBackgroundController();

  router.get("/health", ctrl.health);
  router.get("/", ctrl.get);
  router.post("/refresh", ctrl.refresh);

  return router;
}
