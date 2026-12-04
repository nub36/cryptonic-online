import { describe, expect, it, vi } from "vitest";
import { calculateAtr, calculateVolumeRatio } from "../src/signal-engine/indicators.js";
import { SignalEngine } from "../src/signal-engine/signal-engine.js";
import type { Candle, TerminalSettings } from "../src/types.js";

const settings: TerminalSettings = {
  enabledExchanges: ["binance"],
  analysisTimeframes: ["5m"],
  maxTrackedSymbols: 100,
  min24hVolumeUsdt: 0,
  volumeSpikePercent: 180,
  priceImpulsePercent: 1.8,
  impulseCandles: 3,
  signalCooldownMinutes: 15,
  minLiquidationUsdt: 10,
  liquidationCascadeCount: 3,
  liquidationCascadeWindowSeconds: 60
};

function candles(): Candle[] {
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

describe("signal engine", () => {
  it("detects a volume-backed pump and maps risk targets", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings, onSignal);
    const signal = engine.processCandles("binance", "BTC/USDT", "5m", candles());

    expect(signal).toBeDefined();
    expect(signal?.direction).toBe("pump");
    expect(signal?.entryPrice).toBeGreaterThan(100);
    expect(signal?.stopLoss).toBeLessThan(signal!.entryPrice);
    expect(signal?.tp1).toBeGreaterThan(signal!.entryPrice);
    expect(signal?.tp2).toBeGreaterThan(signal!.tp1);
    expect(signal?.tp3).toBeGreaterThan(signal!.tp2);
    expect(signal?.volumeRatio).toBeGreaterThan(2.8);
  });

  it("suppresses duplicate signals during cooldown", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings, onSignal);
    engine.processCandles("binance", "BTC/USDT", "5m", candles());
    engine.processCandles("binance", "BTC/USDT", "5m", candles());
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it("creates a short liquidation cascade signal", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings, onSignal);
    const signal = engine.createLiquidationCascadeSignal(
      "binance",
      "ETH/USDT",
      "5m",
      2000,
      "short",
      5,
      1_000_000
    );
    expect(signal?.direction).toBe("dump");
    expect(signal?.stopLoss).toBeGreaterThan(2000);
    expect(signal?.tp1).toBeLessThan(2000);
    expect(onSignal).toHaveBeenCalledWith(expect.objectContaining({ type: "liquidation_cascade" }));
  });
});

describe("indicators", () => {
  it("calculates volume baseline ratio and ATR", () => {
    const data = candles();
    expect(calculateVolumeRatio(data, 5)).toBeCloseTo(4, 5);
    expect(calculateAtr(data, 14)).toBeGreaterThan(0);
  });
});
