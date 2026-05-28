import type { Request, Response } from "express";
import { buildAgentContext } from "../services/agentContext/agentContextBuilder.js";
import type {
  AgentContextOptions,
  TfSet,
} from "../services/agentContext/types.js";
import type { MarketDataManager } from "../services/marketData/marketDataManager.js";
import type { Candle } from "../types/candles.js";
import {
  isAllowedTimeframe,
  isValidSymbol,
  normalizeSymbol,
  sendError,
} from "../utils/validation.js";

const ALLOWED_TF_SETS: TfSet[] = ["default", "scalping", "swing"];

function parseNumber(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parseBool(raw: unknown): boolean | null {
  if (typeof raw !== "string") return null;
  if (/^(1|true|yes|on)$/i.test(raw)) return true;
  if (/^(0|false|no|off)$/i.test(raw)) return false;
  return null;
}

export function createAgentContextController(manager: MarketDataManager) {
  return {
    get(req: Request, res: Response): void {
      const symbol = normalizeSymbol(req.params.symbol);
      if (!isValidSymbol(symbol)) {
        sendError(res, 400, `Invalid symbol: ${symbol}`);
        return;
      }

      const info = manager.getSymbol(symbol);
      if (!info) {
        sendError(res, 404, `Symbol ${symbol} is not monitored`);
        return;
      }

      const currentPrice = manager.getCurrentPrice(symbol);
      if (currentPrice === null) {
        sendError(res, 404, `No price available for ${symbol}`);
        return;
      }

      const rawTfSet = (req.query.tfSet as string | undefined)?.trim();
      let tfSet: TfSet = "default";
      if (rawTfSet) {
        if (!ALLOWED_TF_SETS.includes(rawTfSet as TfSet)) {
          sendError(
            res,
            400,
            `Invalid tfSet: ${rawTfSet}. Allowed: ${ALLOWED_TF_SETS.join(", ")}`
          );
          return;
        }
        tfSet = rawTfSet as TfSet;
      }

      const recentTf = (req.query.recentTf as string | undefined)?.trim() ?? "15m";
      if (!isAllowedTimeframe(recentTf)) {
        sendError(res, 400, `Invalid recentTf: ${recentTf}`);
        return;
      }

      const recentCountRaw = req.query.recentCount;
      let recentCount = 30;
      if (recentCountRaw !== undefined) {
        const n = parseNumber(recentCountRaw);
        if (n === null || !Number.isInteger(n) || n < 1 || n > 100) {
          sendError(res, 400, "recentCount must be integer in 1..100");
          return;
        }
        recentCount = n;
      }

      const maxDistancePctRaw = req.query.maxDistancePct;
      let maxDistancePct = 15;
      if (maxDistancePctRaw !== undefined) {
        const n = parseNumber(maxDistancePctRaw);
        if (n === null || n <= 0 || n > 50) {
          sendError(res, 400, "maxDistancePct must be number in (0..50]");
          return;
        }
        maxDistancePct = n;
      }

      const minStrengthRaw = req.query.minStrength;
      let minStrength = 0;
      if (minStrengthRaw !== undefined) {
        const n = parseNumber(minStrengthRaw);
        if (n === null || n < 0 || n > 1) {
          sendError(res, 400, "minStrength must be number in [0..1]");
          return;
        }
        minStrength = n;
      }

      const includeDiagnosticsRaw = req.query.includeDiagnostics;
      let includeDiagnostics = false;
      if (includeDiagnosticsRaw !== undefined) {
        const b = parseBool(includeDiagnosticsRaw);
        if (b === null) {
          sendError(res, 400, "includeDiagnostics must be boolean (true|false)");
          return;
        }
        includeDiagnostics = b;
      }

      const options: AgentContextOptions = {
        tfSet,
        recentTf,
        recentCount,
        maxDistancePct,
        minStrength,
        includeDiagnostics,
      };

      const candlesByTf: Record<string, Candle[]> = {};
      for (const tf of info.timeframes) {
        candlesByTf[tf] = manager.getCandles(symbol, tf);
      }

      const result = buildAgentContext({
        symbol,
        candlesByTf,
        currentPrice,
        monitoredTimeframes: info.timeframes,
        options,
      });

      res.json(result);
    },
  };
}
