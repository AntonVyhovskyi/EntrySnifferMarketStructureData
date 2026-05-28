import { marketConfig } from "./config/marketConfig.js";
import { createApp } from "./app.js";
import { MarketDataManager } from "./services/marketData/marketDataManager.js";
import { logger } from "./utils/logger.js";

async function main(): Promise<void> {
  const manager = new MarketDataManager(marketConfig);

  logger.info("Starting market-zones-service", {
    port: marketConfig.port,
    startupSymbols: marketConfig.startupSymbols,
    defaultTimeframes: marketConfig.defaultTimeframes,
  });

  await manager.startStartupSymbols();

  const app = createApp(manager);

  app.listen(marketConfig.port, () => {
    logger.info(`API listening on http://localhost:${marketConfig.port}`);
    logger.info(`Health:  GET  http://localhost:${marketConfig.port}/health`);
    logger.info(`Symbols: POST http://localhost:${marketConfig.port}/symbols`);
    logger.info(`Zones:   GET  http://localhost:${marketConfig.port}/zones/SOLUSDT`);
  });
}

main().catch((err) => {
  logger.error("Fatal startup error", { error: String(err) });
  process.exit(1);
});
