import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import type { TerminalDatabase } from "../database/database.js";
import type { LiquidationEvent } from "../types.js";
import { createLogger, round, sleep } from "../utils.js";

type StreamName = "binance" | "bybit" | "okx";

interface CascadeRecord {
  createdAt: number;
  side: "long" | "short";
  notionalUsdt: number;
}

export function normalizeLiquidationSymbol(symbol: string): string {
  const firstPart = symbol.toUpperCase().split(/[-_/.]/)[0];
  const clean = firstPart.replace(/(USDT|USDC)$/i, "");
  return clean ? `${clean}/USDT` : "";
}

export function mapBinanceLiquidationSide(side: unknown): "long" | "short" | undefined {
  switch (String(side ?? "").toUpperCase()) {
    case "BUY":
      return "short";
    case "SELL":
      return "long";
    default:
      return undefined;
  }
}

export class LiquidationTracker {
  private readonly sockets = new Map<StreamName, WebSocket>();
  private readonly recent = new Map<string, CascadeRecord[]>();
  private allowedSymbols = new Set<string>();
  private stopped = false;
  private readonly logger = createLogger("liquidations");

  constructor(
    private readonly database: TerminalDatabase,
    private readonly options: {
      cascadeCount: number;
      cascadeWindowSeconds: number;
      streams: Record<StreamName, boolean>;
    },
    private readonly onEvent: (event: LiquidationEvent) => void,
    private readonly onCascade: (
      event: LiquidationEvent,
      cascadeCount: number,
      cascadeNotionalUsdt: number
    ) => void
  ) {}

  setAllowedSymbols(symbols: string[]): void {
    this.allowedSymbols = new Set(symbols.map((symbol) => this.normalizeSymbol(symbol)));
  }

  start(): void {
    if (this.options.streams.binance) this.connectBinance();
    if (this.options.streams.bybit) this.connectBybit();
    if (this.options.streams.okx) this.connectOkx();
  }

  stop(): void {
    this.stopped = true;
    for (const socket of this.sockets.values()) socket.close();
    this.sockets.clear();
  }

  private connectBinance(): void {
    this.connect(
      "binance",
      "wss://fstream.binance.com/ws/!forceOrder@arr",
      (payload) => {
        const records = Array.isArray(payload.data) ? payload.data : [payload.data];
        for (const record of records as Array<Record<string, any>>) {
          const order = record.o ?? record;
          const price = Number(order.ap ?? order.p);
          const quantity = Number(order.z ?? order.q);
          const side = mapBinanceLiquidationSide(order.S);
          if (!side) continue;
          this.accept({
            exchange: "Binance Futures",
            symbol: normalizeLiquidationSymbol(String(order.s ?? "")),
            side,
            price,
            quantity
          });
        }
      }
    );
  }

  private connectBybit(): void {
    this.connect(
      "bybit",
      "wss://stream.bybit.com/v5/public/linear",
      (payload) => {
        const data = Array.isArray(payload.data) ? payload.data : [payload.data];
        for (const item of data as Array<Record<string, any>>) {
          this.accept({
            exchange: "Bybit Futures",
            symbol: this.normalizeSymbol(String(item.symbol ?? payload.topic?.split(".")[1] ?? "")),
            side: String(item.side).toUpperCase() === "SELL" ? "long" : "short",
            price: Number(item.price),
            quantity: Number(item.size)
          });
        }
      },
      () => JSON.stringify({ op: "subscribe", args: ["liquidation"] })
    );
  }

  private connectOkx(): void {
    this.connect(
      "okx",
      "wss://ws.okx.com:8443/ws/v5/public",
      (payload) => {
        for (const item of (payload.data ?? []) as Array<Record<string, any>>) {
          const details = Array.isArray(item.details) ? item.details : [item];
          for (const detail of details as Array<Record<string, any>>) {
            this.accept({
              exchange: "OKX Futures",
              symbol: this.normalizeSymbol(String(detail.instId ?? item.instId ?? "")),
              side: String(detail.posSide ?? detail.side).toUpperCase() === "LONG" ? "long" : "short",
              price: Number(detail.bkPx ?? detail.price),
              quantity: Number(detail.sz ?? detail.size)
            });
          }
        }
      },
      () =>
        JSON.stringify({
          op: "subscribe",
          args: [{ channel: "liquidation-orders", instType: "SWAP" }]
        })
    );
  }

  private connect(
    name: StreamName,
    url: string,
    handler: (payload: Record<string, any>) => void,
    subscribe?: () => string
  ): void {
    const socket = new WebSocket(url);
    this.sockets.set(name, socket);
    socket.on("open", () => {
      this.logger.info(`${name} liquidation stream connected`);
      if (subscribe) socket.send(subscribe());
    });
    socket.on("message", (buffer) => {
      try {
        const payload = JSON.parse(buffer.toString()) as Record<string, any>;
        handler(payload);
      } catch (error) {
        this.logger.warn(`${name} message parse failed`, String(error));
      }
    });
    socket.on("error", (error) => this.logger.warn(`${name} stream error`, error.message));
    socket.on("close", async () => {
      this.sockets.delete(name);
      if (this.stopped) return;
      await sleep(3_000);
      if (!this.stopped) this.connect(name, url, handler, subscribe);
    });
  }

  private accept(input: {
    exchange: string;
    symbol: string;
    side: "long" | "short";
    price: number;
    quantity: number;
  }): void {
    const symbol = this.normalizeSymbol(input.symbol);
    const notionalUsdt = round(input.price * input.quantity, 2);
    if (!symbol || !Number.isFinite(notionalUsdt) || notionalUsdt < 0) {
      return;
    }
    const event: LiquidationEvent = {
      id: randomUUID(),
      createdAt: Date.now(),
      timestamp: Date.now(),
      exchange: input.exchange,
      symbol,
      side: input.side,
      price: round(input.price, 8),
      quantity: round(input.quantity, 8),
      qty: round(input.quantity, 8),
      notionalUsdt,
      usdValue: notionalUsdt
    };
    this.database.insertLiquidation(event);
    this.onEvent(event);
    this.detectCascade(event);
  }

  private detectCascade(event: LiquidationEvent): void {
    const key = `${event.symbol}:${event.side}`;
    const now = Date.now();
    const cutoff = now - this.options.cascadeWindowSeconds * 1_000;
    const records = (this.recent.get(key) ?? []).filter((record) => record.createdAt >= cutoff);
    records.push({ createdAt: now, side: event.side, notionalUsdt: event.notionalUsdt });
    this.recent.set(key, records);
    if (records.length >= this.options.cascadeCount) {
      const total = records.reduce((sum, record) => sum + record.notionalUsdt, 0);
      this.onCascade(event, records.length, round(total, 2));
      this.recent.delete(key);
    }
  }

  private normalizeSymbol(symbol: string): string {
    return normalizeLiquidationSymbol(symbol);
  }
}
