import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TerminalDatabase } from "../src/database/database.js";
import type { TradingSignal } from "../src/types.js";

function signal(overrides: Partial<TradingSignal> = {}): TradingSignal {
  const createdAt = overrides.createdAt ?? Date.now();
  return {
    id: crypto.randomUUID(),
    createdAt,
    updatedAt: createdAt,
    exchange: "binance",
    symbol: "BTC/USDT",
    timeframe: "5m",
    mode: "scalp",
    direction: "pump",
    type: "pump",
    detectorType: "volume_price",
    strategy: "bollinger_breakout",
    priority: "normal",
    confidence: 90,
    entryPrice: 100,
    stopLoss: 98,
    tp1: 104,
    tp2: 106,
    tp3: 110,
    atr: 1.6,
    rvol: 3.2,
    volumeRatio: 3.2,
    candleBodyRatio: 72,
    btcTrend: "bullish",
    liquidationVolume60s: 35_000,
    maePercent: 0,
    mfePercent: 0,
    durationMinutes: 0,
    expiresAt: createdAt + 30 * 60_000,
    priceChangePercent: 2.4,
    status: "active",
    tpHit: 0,
    metadata: { source: "test" },
    ...overrides
  };
}

describe("terminal database", () => {
  it("persists deep telemetry and reports calibrated performance statistics", () => {
    const database = new TerminalDatabase(":memory:");
    const first = signal();
    const second = signal({
      id: crypto.randomUUID(),
      symbol: "ETH/USDT",
      mode: "swing",
      timeframe: "15m",
      type: "dump",
      direction: "dump",
      strategy: "smc_sniper"
    });
    const third = signal({
      id: crypto.randomUUID(),
      symbol: "SOL/USDT",
      mode: "scalp",
      type: "dump",
      direction: "dump"
    });
    database.insertSignal(first);
    database.insertSignal(second);
    database.insertSignal(third);
    database.updateSignalLifecycle(second.id, {
      status: "tp2_hit",
      tpHit: 2,
      maePercent: 0.8,
      mfePercent: 4.2,
      durationMinutes: 95
    });
    database.updateSignalLifecycle(third.id, {
      status: "sl_hit",
      maePercent: 2.1,
      mfePercent: 0.3,
      durationMinutes: 12
    });

    const stats = database.getSignalStats();
    expect(stats.total).toBe(3);
    expect(stats.active).toBe(1);
    expect(stats.wins).toBe(1);
    expect(stats.losses).toBe(1);
    expect(stats.winRate).toBe(50);
    expect(stats.averageMaePercent).toBeGreaterThan(0);
    expect(stats.averageMfePercent).toBeGreaterThan(0);
    expect(database.listSignals({ type: "dump" })).toHaveLength(2);
    expect(database.listSignals({ mode: "swing" })).toHaveLength(1);
    expect(database.listSignals({ strategy: "smc_sniper" })).toHaveLength(1);
    expect(database.listSignals({ strategy: "liquidation_reversal" })).toHaveLength(0);

    const updated = database.getSignal(second.id);
    expect(updated?.status).toBe("tp2_hit");
    expect(updated?.maePercent).toBe(0.8);
    expect(updated?.mfePercent).toBe(4.2);
    expect(updated?.durationMinutes).toBe(95);
    database.close();
  });

  it("exports CSV telemetry with date, type and mode filters", () => {
    const database = new TerminalDatabase(":memory:");
    const start = Date.parse("2026-01-10T00:00:00.000Z");
    database.insertSignal(
      signal({
        symbol: "BTC/USDT",
        mode: "scalp",
        type: "pump",
        createdAt: start
      })
    );
    database.insertSignal(
      signal({
        id: crypto.randomUUID(),
        symbol: "ETH/USDT",
        mode: "swing",
        type: "dump",
        direction: "dump",
        createdAt: start + 60_000
      })
    );

    const csv = database.exportSignalsCsv({
      from: start,
      to: start + 30_000,
      type: "pump",
      mode: "scalp"
    });
    expect(csv).toContain("mode,type,detector_type");
    expect(csv).toContain("candle_body_ratio");
    expect(csv).toContain("liquidation_volume_60s");
    expect(csv).toContain("mae_percent");
    expect(csv).toContain("mfe_percent");
    expect(csv).toContain("duration_minutes");
    expect(csv).toContain("BTC/USDT");
    expect(csv).not.toContain("ETH/USDT");
    database.close();
  });

  it("preserves detector type when SQLite migrations run again", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cryptonic-database-"));
    const databasePath = path.join(directory, "signals.db");
    try {
      const original = signal({
        detectorType: "liquidation_cascade",
        strategy: "liquidation_reversal"
      });
      let database = new TerminalDatabase(databasePath);
      database.insertSignal(original);
      database.close();

      database = new TerminalDatabase(databasePath);
      const persisted = database.getSignal(original.id);
      expect(persisted?.detectorType).toBe("liquidation_cascade");
      expect(persisted?.strategy).toBe("liquidation_reversal");
      database.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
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
