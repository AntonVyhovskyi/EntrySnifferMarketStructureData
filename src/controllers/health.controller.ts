import type { Request, Response } from "express";
import type { MarketConfig } from "../config/marketConfig.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import type { HealthResponse } from "../types/market.js";

export function createHealthHandler(
  manager: MarketDataManager,
  config: MarketConfig
) {
  return (_req: Request, res: Response): void => {
    const status = manager.getStatus();
    const body: HealthResponse = {
      ok: true,
      port: config.port,
      activeSymbols: status.activeSymbols,
      config: {
        defaultTimeframes: config.defaultTimeframes,
        historyLimit: config.historyLimit,
        maxCandlesPerTimeframe: config.maxCandlesPerTimeframe,
      },
      cacheStatus: status.cacheStatus,
    };
    res.json(body);
  };
}
