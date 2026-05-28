import type { Candle } from "../../types/candles.js";
import type { EntryContext } from "../entryContext/types.js";
import type { LevelsResult } from "../marketSnapshot/levelsBuilder.js";
import type { NearestZones } from "../marketSnapshot/nearestZones.js";
import type { DayRange, TimeframeMetrics } from "../marketSnapshot/snapshotBuilder.js";
import type { Diagnostics, RiskFlag } from "../marketStructure/types.js";

export type TfSet = "default" | "scalping" | "swing";
export type DataStatus = "ok" | "partial" | "insufficient";
export type AgentDirection = "long" | "short" | "neutral" | "mixed";
export type AgentRisk = "low" | "medium" | "high";

export const TF_SETS: Record<TfSet, string[]> = {
  default: ["1m", "5m", "15m", "1h"],
  scalping: ["1m", "5m", "15m"],
  swing: ["15m", "1h", "4h"],
};

/**
 * What the service does NOT currently expose. The agent must know to
 * not ask for these — they are not implemented yet.
 */
export const MISSING_DATA = [
  "funding_not_available",
  "open_interest_not_available",
  "liquidations_not_available",
  "orderbook_not_available",
] as const;

export interface AgentContextOptions {
  tfSet?: TfSet;
  recentTf?: string;
  recentCount?: number;
  maxDistancePct?: number;
  minStrength?: number;
  includeDiagnostics?: boolean;
}

export interface AgentMeta {
  source: "binance_futures";
  service: "market-data-service";
  purpose: "entrysniffer_ai_context";
  timeframes: string[];
  dataStatus: DataStatus;
  warnings: string[];
}

export interface AgentMarketData {
  latestPrice: number;
  dayRange: DayRange;
}

export interface AgentTimeframeEntry extends TimeframeMetrics {
  /** Present only when ?includeDiagnostics=true. */
  diagnostics?: Diagnostics;
}

export interface AgentSummary {
  direction: AgentDirection;
  confidence: number;
  risk: AgentRisk;
  mainReasons: string[];
  riskFlags: RiskFlag[];
  missingData: string[];
}

export interface AgentContextResult {
  symbol: string;
  generatedAt: number;
  currentPrice: number;
  meta: AgentMeta;
  marketData: AgentMarketData;
  multiTimeframeSnapshot: Record<string, AgentTimeframeEntry>;
  supportResistance: {
    nearest: NearestZones;
    levels: LevelsResult;
  };
  recentCandles: Record<string, Candle[]>;
  agentSummary: AgentSummary;
  entryContext: EntryContext;
}
