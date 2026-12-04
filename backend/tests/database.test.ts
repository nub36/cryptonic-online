import { describe, expect, it } from "vitest";
import { TerminalDatabase } from "../src/database/database.js";
import type { TradingSignal } from "../src/types.js";

function signal(overrides: Partial<TradingSignal> = {}): TradingSignal {
  return {
    id: crypto.randomUUID(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    exchange: "binance",
    symbol: "BTC/USDT",
    timeframe: "5m",
    direction: "pump",
    type: "volume_price",
    confidence: 90,
    entryPrice: 100,
    stopLoss: 98,
    tp1: 104,
    tp2: 106,
    tp3: 110,
    atr: 1.6,
    volumeRatio: 3.2,
    priceChangePercent: 2.4,
    status: "active",
    tpHit: 0,
    metadata: { source: "test" },
    ...overrides
  };
}

describe("terminal database", () => {
  it("persists signals and reports performance statistics", () => {
    const database = new TerminalDatabase(":memory:");
    const first = signal();
    const second = signal({ id: crypto.randomUUID(), symbol: "ETH/USDT" });
    const third = signal({ id: crypto.randomUUID(), symbol: "SOL/USDT" });
    database.insertSignal(first);
    database.insertSignal(second);
    database.insertSignal(third);
    database.updateSignalStatus(second.id, "closed_tp", 1);
    database.updateSignalStatus(third.id, "closed_sl");

    const stats = database.getSignalStats();
    expect(stats.total).toBe(3);
    expect(stats.active).toBe(1);
    expect(stats.wins).toBe(1);
    expect(stats.losses).toBe(1);
    expect(stats.winRate).toBe(50);
    expect(database.listSignals({ symbol: "BTC/USDT" })).toHaveLength(1);
    database.close();
  });

  it("stores settings and liquidation events", () => {
    const database = new TerminalDatabase(":memory:");
    database.setSetting("test", JSON.stringify({ enabled: true }));
    database.insertLiquidation({
      id: "liq-1",
      createdAt: Date.now(),
      exchange: "binance",
      symbol: "BTC/USDT",
      side: "long",
      price: 100_000,
      quantity: 1,
      notionalUsdt: 100_000
    });
    expect(JSON.parse(database.getSetting("test")!)).toEqual({ enabled: true });
    expect(database.listLiquidations()).toHaveLength(1);
    database.close();
  });
});
