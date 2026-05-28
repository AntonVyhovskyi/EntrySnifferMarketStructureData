import type { BackgroundSymbol } from "../../../config/marketBackgroundConfig.js";
import { MACRO_BACKGROUND_SYMBOLS } from "../../../config/marketBackgroundConfig.js";
import type { Candle } from "../../../types/candles.js";
import type {
  MarketProvider,
  ProviderCandlesResult,
  ProviderQuote,
} from "./MarketProvider.js";

/** Baseline prices for deterministic mock macro series. */
const MOCK_BASE: Record<string, { price: number; vol: number }> = {
  XAUUSD: { price: 2650, vol: 0.004 },
  WTI: { price: 72.5, vol: 0.012 },
  EURUSD: { price: 1.085, vol: 0.003 },
  SP500: { price: 5200, vol: 0.006 },
};

const TF_MS: Record<string, number> = {
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
};

function hashSeed(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function generateMockCandles(
  symbol: BackgroundSymbol,
  timeframe: string,
  limit: number
): Candle[] {
  const base = MOCK_BASE[symbol] ?? { price: 100, vol: 0.01 };
  const tfMs = TF_MS[timeframe] ?? 3_600_000;
  const now = Date.now();
  const seed = hashSeed(`${symbol}:${timeframe}`);
  const candles: Candle[] = [];

  let price = base.price;
  for (let i = limit - 1; i >= 0; i--) {
    const ts = now - i * tfMs;
    const phase = (seed + i * 17) % 1000;
    const drift = Math.sin(phase / 40) * base.vol * base.price * 2;
    const noise = ((phase % 50) - 25) * 0.0008 * base.price;
    const open = price;
    const close = price + drift + noise;
    const wick = base.vol * base.price * 0.8;
    const high = Math.max(open, close) + wick * (0.3 + (phase % 7) / 10);
    const low = Math.min(open, close) - wick * (0.3 + (phase % 5) / 10);
    const volume = 1000 + (phase % 500);

    candles.push({
      ts,
      open,
      high,
      low,
      close,
      volume,
      isClosed: true,
    });
    price = close;
  }

  return candles;
}

export class MockMacroProvider implements MarketProvider {
  readonly name = "mock_macro";

  supports(symbol: BackgroundSymbol): boolean {
    return (MACRO_BACKGROUND_SYMBOLS as readonly string[]).includes(symbol);
  }

  async fetchQuote(symbol: BackgroundSymbol): Promise<ProviderQuote> {
    const candles = generateMockCandles(symbol, "1h", 48);
    const last = candles[candles.length - 1];
    const first = candles[0];
    const changePct =
      first.close > 0
        ? ((last.close - first.close) / first.close) * 100
        : null;

    const highs = candles.map((c) => c.high);
    const lows = candles.map((c) => c.low);

    return {
      symbol,
      price: last.close,
      changePct24h: changePct,
      high: Math.max(...highs),
      low: Math.min(...lows),
      volume: candles.reduce((s, c) => s + c.volume, 0),
      updatedAt: last.ts,
    };
  }

  async fetchCandles(
    symbol: BackgroundSymbol,
    timeframe: string,
    limit: number
  ): Promise<ProviderCandlesResult> {
    return {
      symbol,
      timeframe,
      candles: generateMockCandles(symbol, timeframe, limit),
      dataSource: "mock",
      isMock: true,
    };
  }
}
