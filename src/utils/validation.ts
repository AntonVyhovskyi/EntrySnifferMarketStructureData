import type { ApiErrorBody } from "../types/market.js";
import type { Response } from "express";

export const ALLOWED_TIMEFRAMES = [
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "4h",
  "1d",
] as const;

export type AllowedTimeframe = (typeof ALLOWED_TIMEFRAMES)[number];

const SYMBOL_REGEX = /^[A-Z0-9]+$/;

export function normalizeSymbol(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidSymbol(symbol: string): boolean {
  return SYMBOL_REGEX.test(symbol) && symbol.length >= 5;
}

export function isAllowedTimeframe(tf: string): tf is AllowedTimeframe {
  return (ALLOWED_TIMEFRAMES as readonly string[]).includes(tf);
}

export function validateTimeframes(
  timeframes: string[] | undefined,
  defaults: string[]
): { ok: true; timeframes: string[] } | { ok: false; message: string } {
  const list = timeframes?.length ? timeframes : defaults;

  if (list.length === 0) {
    return { ok: false, message: "At least one timeframe is required" };
  }

  for (const tf of list) {
    if (!isAllowedTimeframe(tf)) {
      return {
        ok: false,
        message: `Invalid timeframe: ${tf}. Allowed: ${ALLOWED_TIMEFRAMES.join(", ")}`,
      };
    }
  }

  return { ok: true, timeframes: list };
}

export function sendError(
  res: Response,
  status: number,
  message: string,
  details: Record<string, unknown> = {}
): void {
  const body: ApiErrorBody = { error: true, message, details };
  res.status(status).json(body);
}

export function parseTimeframesQuery(
  raw: string | undefined,
  fallback: string[]
): string[] {
  if (!raw?.trim()) return fallback;
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
