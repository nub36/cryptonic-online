import { describe, expect, it, vi } from "vitest";
import {
  calculateAtr,
  calculateCurrentVolumeRatio,
  calculateVolumeRatio
} from "../src/signal-engine/indicators.js";
import { SignalEngine } from "../src/signal-engine/signal-engine.js";
import type { Candle, TerminalSettings, TradingMode } from "../src/types.js";

function settings(overrides: Partial<TerminalSettings> = {}): TerminalSettings {
  return {
    mode: "scalp",
    enabledExchanges: ["binance"],
    analysisTimeframes: ["1m", "5m"],
    maxTrackedSymbols: 100,
    min24hVolumeUsdt: 0,
    volumeSpikePercent: 180,
    priceImpulsePercent: 1.8,
    impulseCandles: 3,
    signalCooldownMinutes: 45,
    minLiquidationUsdt: 10,
    liquidationCascadeCount: 3,
    liquidationCascadeWindowSeconds: 60,
    ...overrides
  };
}

function volumeCandles(): Candle[] {
  return Array.from({ length: 80 }, (_, index) => {
    const isImpulse = index >= 77;
    const close = isImpulse ? 100 + (index - 76) * 1.8 : 100 + Math.sin(index) * 0.1;
    return {
      time: index * 300,
      open: close - 0.2,
      high: close + 0.6,
      low: close - 0.7,
      close,
      volume: index >= 75 ? 400 : 100
    };
  });
}

function signalCandles(direction: "pump" | "dump" = "pump"): Candle[] {
  return Array.from({ length: 80 }, (_, index) => {
    const impulseIndex = Math.max(0, index - 76);
    const signedMove = direction === "pump" ? impulseIndex * 2 : -impulseIndex * 2;
    const close = 100 + signedMove;
    const isSignalShape = index >= 76;
    if (!isSignalShape) {
      return {
        time: index * 300,
        open: close - 0.05,
        high: close + 0.05,
        low: close - 0.1,
        close,
        volume: 100
      };
    }

    const open = direction === "pump" ? close - 1 : close + 1;
    return {
      time: index * 300,
      open,
      high: direction === "pump" ? close : open + 0.1,
      low: direction === "pump" ? open - 0.1 : close,
      close,
      volume: index === 79 ? 400 : 100
    };
  });
}

function context(
  mode: TradingMode,
  direction: "pump" | "dump",
  liquidationVolume60s = 0
): {
  btcTrend: "bullish" | "bearish" | "neutral";
  btcChangePercent: number;
  liquidationVolume60s: { long: number; short: number };
} {
  return {
    btcTrend: direction === "pump" ? "bullish" : "bearish",
    btcChangePercent: direction === "pump" ? -0.2 : 0.2,
    liquidationVolume60s: {
      long: direction === "dump" ? liquidationVolume60s : 0,
      short: direction === "pump" ? liquidationVolume60s : 0
    }
  };
}

describe("signal engine", () => {
  it("detects a scalp pump with calibrated RVOL, body ratio and risk targets", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings(), onSignal);
    const candles = signalCandles("pump");
    const signal = engine.processCandles("binance", "BTC/USDT", "5m", candles);

    expect(signal).toBeDefined();
    expect(signal?.mode).toBe("scalp");
    expect(signal?.type).toBe("pump");
    expect(signal?.detectorType).toBe("volume_price");
    expect(signal?.rvol).toBeGreaterThanOrEqual(2.5);
    expect(signal?.candleBodyRatio).toBeGreaterThanOrEqual(60);
    const risk = signal!.entryPrice - signal!.stopLoss;
    expect((signal!.tp1 - signal!.entryPrice) / risk).toBeCloseTo(1.5, 5);
    expect((signal!.tp2 - signal!.entryPrice) / risk).toBeCloseTo(2.5, 5);
    expect(signal!.expiresAt - signal!.createdAt).toBe(30 * 60_000);
  });

  it("enforces swing rules and BTC regime for altcoin longs", () => {
    const onSignal = vi.fn();
    const swingSettings = settings({
      mode: "swing",
      analysisTimeframes: ["15m", "1h"]
    });
    const engine = new SignalEngine(swingSettings, onSignal);
    const signal = engine.processCandles(
      "binance",
      "ETH/USDT",
      "15m",
      signalCandles("pump"),
      context("swing", "pump", 40_000)
    );

    expect(signal).toBeDefined();
    expect(signal?.mode).toBe("swing");
    expect(signal?.rvol).toBeGreaterThanOrEqual(3.5);
    expect(signal?.candleBodyRatio).toBeGreaterThanOrEqual(70);
    expect(signal?.btcTrend).toBe("bullish");
    expect(signal?.priority).toBe("high");
    expect(signal?.liquidationVolume60s).toBe(40_000);
    const risk = signal!.entryPrice - signal!.stopLoss;
    expect((signal!.tp1 - signal!.entryPrice) / risk).toBeCloseTo(2, 5);
    expect((signal!.tp2 - signal!.entryPrice) / risk).toBeCloseTo(4, 5);
  });

  it("rejects swing longs when BTC regime is incompatible", () => {
    const engine = new SignalEngine(
      settings({ mode: "swing", analysisTimeframes: ["15m", "1h"] }),
      vi.fn()
    );
    const signal = engine.processCandles(
      "binance",
      "ETH/USDT",
      "15m",
      signalCandles("pump"),
      {
        btcTrend: "bearish",
        btcChangePercent: -1,
        liquidationVolume60s: { long: 0, short: 0 }
      }
    );
    expect(signal).toBeUndefined();
  });

  it("uses one 45-minute cooldown per symbol across opposite signals", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings(), onSignal);
    expect(engine.processCandles("binance", "BTC/USDT", "5m", signalCandles("pump"))).toBeDefined();
    expect(engine.processCandles("kucoin", "BTC/USDT", "5m", signalCandles("dump"))).toBeUndefined();
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it("creates a liquidation cascade signal with pump/dump telemetry type", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings(), onSignal);
    const signal = engine.createLiquidationCascadeSignal(
      "binance",
      "ETH/USDT",
      "5m",
      2000,
      "short",
      5,
      1_000_000
    );

    expect(signal?.type).toBe("dump");
    expect(signal?.detectorType).toBe("liquidation_cascade");
    expect(signal?.priority).toBe("critical");
    expect(signal?.stopLoss).toBeGreaterThan(2000);
    expect(signal?.tp1).toBeLessThan(2000);
    expect(onSignal).toHaveBeenCalledWith(expect.objectContaining({ type: "dump" }));
  });
});

describe("indicators", () => {
  it("calculates current RVOL, volume baseline ratio and ATR", () => {
    const data = volumeCandles();
    expect(calculateCurrentVolumeRatio(data, 30)).toBeCloseTo(2.857, 2);
    expect(calculateVolumeRatio(data, 5)).toBeCloseTo(4, 5);
    expect(calculateAtr(data, 14)).toBeGreaterThan(0);
  });
});
