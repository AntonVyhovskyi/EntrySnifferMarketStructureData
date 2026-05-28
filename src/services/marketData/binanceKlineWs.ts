import WebSocket from "ws";
import type { MarketConfig } from "../../config/marketConfig.js";
import type { Candle } from "../../types/candles.js";
import type { WsConnectionStatus } from "../../types/market.js";
import { logger } from "../../utils/logger.js";

interface BinanceKlineMessage {
  e?: string;
  k?: {
    t: number;
    o: string;
    h: string;
    l: string;
    c: string;
    v: string;
    x: boolean;
  };
}

export type KlineHandler = (candle: Candle) => void;

export class BinanceKlineWs {
  private ws: WebSocket | null = null;
  private status: WsConnectionStatus = "closed";
  private stopped = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly symbol: string,
    private readonly timeframe: string,
    private readonly config: Pick<MarketConfig, "binanceFuturesWsBaseUrl">,
    private readonly onCandle: KlineHandler
  ) {}

  getStatus(): WsConnectionStatus {
    return this.status;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
    this.status = "closed";
    logger.info("WebSocket stopped", {
      symbol: this.symbol,
      timeframe: this.timeframe,
    });
  }

  private streamUrl(): string {
    const sym = this.symbol.toLowerCase();
    return `${this.config.binanceFuturesWsBaseUrl}/${sym}@kline_${this.timeframe}`;
  }

  private connect(): void {
    if (this.stopped) return;

    this.status = "connecting";
    const url = this.streamUrl();

    try {
      this.ws = new WebSocket(url);
    } catch (err) {
      this.status = "error";
      logger.error("WebSocket create failed", {
        symbol: this.symbol,
        timeframe: this.timeframe,
        error: String(err),
      });
      this.scheduleReconnect();
      return;
    }

    this.ws.on("open", () => {
      this.status = "open";
      this.reconnectAttempt = 0;
      logger.info("WebSocket connected", {
        symbol: this.symbol,
        timeframe: this.timeframe,
      });
    });

    this.ws.on("message", (data) => {
      try {
        const parsed = JSON.parse(data.toString()) as BinanceKlineMessage;
        const k = parsed.k;
        if (!k) return;

        const candle: Candle = {
          ts: k.t,
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v),
          isClosed: k.x,
        };

        this.onCandle(candle);
      } catch (err) {
        logger.warn("WebSocket message parse error", {
          symbol: this.symbol,
          timeframe: this.timeframe,
          error: String(err),
        });
      }
    });

    this.ws.on("error", (err) => {
      this.status = "error";
      logger.error("WebSocket error", {
        symbol: this.symbol,
        timeframe: this.timeframe,
        error: String(err),
      });
    });

    this.ws.on("close", () => {
      this.status = "closed";
      this.ws = null;
      if (!this.stopped) {
        logger.warn("WebSocket disconnected, reconnecting", {
          symbol: this.symbol,
          timeframe: this.timeframe,
        });
        this.scheduleReconnect();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;

    this.reconnectAttempt += 1;
    const delay = Math.min(1000 * 2 ** this.reconnectAttempt, 30_000);
    this.status = "connecting";

    logger.info("WebSocket reconnecting", {
      symbol: this.symbol,
      timeframe: this.timeframe,
      attempt: this.reconnectAttempt,
      delayMs: delay,
    });

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}
