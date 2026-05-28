import express from "express";
import { marketConfig } from "./config/marketConfig.js";
import type { MarketDataManager } from "./services/marketData/marketDataManager.js";
import { createHealthRouter } from "./routes/health.routes.js";
import { createSymbolsRouter } from "./routes/symbols.routes.js";
import { createCandlesRouter } from "./routes/candles.routes.js";
import { createZonesRouter } from "./routes/zones.routes.js";
import {
  createNearestRouter,
  createSnapshotRouter,
} from "./routes/snapshot.routes.js";
import { createContextRouter } from "./routes/context.routes.js";
import { createLevelsRouter } from "./routes/levels.routes.js";
import { createMarketStructureRouter } from "./routes/marketStructure.routes.js";
import { createAgentContextRouter } from "./routes/agentContext.routes.js";
import { createMarketBackgroundRouter } from "./routes/marketBackgroundRouter.js";
import { sendError } from "./utils/validation.js";

export function createApp(manager: MarketDataManager) {
  const app = express();

  app.use(express.json({ limit: "10mb" }));

  app.use("/health", createHealthRouter(manager, marketConfig));
  app.use("/symbols", createSymbolsRouter(manager));
  app.use("/candles", createCandlesRouter(manager, marketConfig));
  app.use("/zones", createZonesRouter(manager, marketConfig));
  app.use("/snapshot", createSnapshotRouter(manager));
  app.use("/nearest", createNearestRouter(manager));
  app.use("/levels", createLevelsRouter(manager));
  app.use("/context", createContextRouter(manager));
  app.use("/marketStructure", createMarketStructureRouter(manager));
  app.use("/agentContext", createAgentContextRouter(manager));
  app.use("/market-background", createMarketBackgroundRouter());

  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err instanceof SyntaxError && "body" in err) {
        sendError(res, 400, "Invalid JSON body");
        return;
      }
      sendError(res, 500, err.message || "Internal server error");
    }
  );

  return app;
}
