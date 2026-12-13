import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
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

  it("neutralizes spreadsheet formula injection in CSV exports", () => {
    const database = new TerminalDatabase(":memory:");
    database.insertSignal(
      signal({
        id: "=2+2",
        symbol: "+payload",
        metadata: { note: "safe" }
      })
    );

    const csv = database.exportSignalsCsv();
    expect(csv).toContain(`"'=2+2"`);
    expect(csv).toContain(`"'+payload"`);
    expect(csv).not.toContain(`",=2+2"`);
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
      timestamp: Date.now(),
      exchange: "binance",
      symbol: "BTC/USDT",
      side: "long",
      price: 100_000,
      quantity: 1,
      qty: 1,
      notionalUsdt: 100_000,
      usdValue: 100_000
    });
    expect(JSON.parse(database.getSetting("test")!)).toEqual({ enabled: true });
    const stored = database.listLiquidations();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      symbol: "BTC/USDT",
      qty: 1,
      usdValue: 100_000
    });
    database.close();
  });

  it("migrates legacy signal constraints and persists Min/Max breakeven protection", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cryptonic-legacy-signals-"));
    const databasePath = path.join(directory, "signals.db");
    try {
      const legacy = new Database(databasePath);
      legacy.exec(`
        CREATE TABLE signals (
          id TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          exchange TEXT NOT NULL,
          symbol TEXT NOT NULL,
          timeframe TEXT NOT NULL,
          direction TEXT NOT NULL,
          type TEXT NOT NULL,
          confidence REAL NOT NULL,
          entry_price REAL NOT NULL,
          stop_loss REAL NOT NULL,
          tp1 REAL NOT NULL,
          tp2 REAL NOT NULL,
          tp3 REAL NOT NULL,
          atr REAL NOT NULL,
          volume_ratio REAL NOT NULL,
          price_change_percent REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          tp_hit INTEGER NOT NULL DEFAULT 0,
          metadata TEXT NOT NULL DEFAULT '{}',
          strategy TEXT NOT NULL DEFAULT 'bollinger_breakout'
            CHECK (strategy IN ('smc_sniper', 'bollinger_breakout', 'liquidation_reversal'))
        )
      `);
      legacy.close();

      const database = new TerminalDatabase(databasePath);
      const minMax = signal({
        strategy: "min_max_liquidity_ob",
        timeframe: "15m",
        mode: "swing",
        tp3: 112,
        metadata: {
          fsmState: "SETUP_REVERSAL",
          breakevenStop: 100.2,
          tradePlan: { direction: "long" }
        }
      });
      database.insertSignal(minMax);
      database.updateSignalLifecycle(minMax.id, {
        status: "breakeven_protected",
        tpHit: 1,
        stopLoss: 100.2
      });

      expect(database.getSignal(minMax.id)).toMatchObject({
        strategy: "min_max_liquidity_ob",
        status: "breakeven_protected",
        stopLoss: 100.2,
        tp3: 112
      });
      expect(database.getActiveSignals().map((item) => item.id)).toContain(minMax.id);
      database.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps the newest 500 liquidations and filters by USD value", () => {
    const database = new TerminalDatabase(":memory:");
    for (let index = 0; index < 510; index += 1) {
      database.insertLiquidation({
        id: `liq-${index}`,
        createdAt: 1_000 + index,
        timestamp: 1_000 + index,
        exchange: "Binance Futures",
        symbol: "BTC/USDT",
        side: index % 2 === 0 ? "long" : "short",
        price: 100_000,
        quantity: 1,
        qty: 1,
        notionalUsdt: index < 5 ? 1_000 : 10_000,
        usdValue: index < 5 ? 1_000 : 10_000
      });
    }
    const all = database.listLiquidations({ limit: 500, minUsd: 0 });
    expect(all).toHaveLength(500);
    expect(all[0]?.id).toBe("liq-509");
    expect(database.listLiquidations({ limit: 500, minUsd: 5_000 })).toHaveLength(500);
    database.close();
  });

  it("stores, lists and deactivates web push subscriptions", () => {
    const database = new TerminalDatabase(":memory:");
    const subscription = {
      endpoint: "https://push.example.test/sub-1",
      expirationTime: null,
      keys: { p256dh: "public-key", auth: "auth-secret" }
    };
    database.upsertPushSubscription(subscription);
    database.upsertPushSubscription({
      ...subscription,
      keys: { p256dh: "rotated-key", auth: "rotated-auth" }
    });
    expect(database.listPushSubscriptions()).toHaveLength(1);
    expect(database.listPushSubscriptions()[0]?.keys.p256dh).toBe("rotated-key");
    database.removePushSubscription(subscription.endpoint);
    expect(database.listPushSubscriptions()).toHaveLength(0);
    database.close();
  });

  it("migrates legacy liquidation amount columns and preserves the legacy side constraint", () => {
    const directory = mkdtempSync(path.join(tmpdir(), "cryptonic-legacy-liquidations-"));
    const databasePath = path.join(directory, "liquidations.db");
    try {
      const legacy = new Database(databasePath);
      legacy.exec(`
        CREATE TABLE liquidations (
          id TEXT PRIMARY KEY,
          symbol TEXT NOT NULL,
          exchange TEXT NOT NULL,
          side TEXT NOT NULL CHECK (side IN ('long', 'short')),
          price REAL NOT NULL,
          amount REAL NOT NULL,
          created_at INTEGER NOT NULL
        )
      `);
      legacy.close();

      const database = new TerminalDatabase(databasePath);
      database.insertLiquidation({
        id: "legacy-liquidation",
        createdAt: 1_700_000_000_000,
        timestamp: 1_700_000_000_000,
        exchange: "Binance Futures",
        symbol: "BTC/USDT",
        side: "short",
        price: 100,
        quantity: 2,
        qty: 2,
        notionalUsdt: 200,
        usdValue: 200
      });
      expect(database.listLiquidations()).toHaveLength(1);
      expect(database.listLiquidations()[0]).toMatchObject({
        id: "legacy-liquidation",
        side: "short",
        qty: 2,
        usdValue: 200
      });
      database.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
