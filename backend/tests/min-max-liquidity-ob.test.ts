import { describe, expect, it } from "vitest";
import {
  analyzeMinMaxLiquidityOb,
  detectChangeOfCharacter,
  detectLiquiditySweep,
  shouldProtectBreakeven
} from "../src/signal-engine/min-max-liquidity-ob.js";
import type { Candle } from "../src/types.js";

function candle(index: number, overrides: Partial<Candle> = {}): Candle {
  return {
    time: (index + 1) * 300,
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    volume: 100,
    ...overrides
  };
}

function breakoutFixture(lastVolume = 300) {
  const rangeCandles = Array.from({ length: 48 }, (_, index) => candle(index));
  rangeCandles[43] = candle(43, { open: 108, close: 107, high: 108.2, low: 106.8, volume: 300 });
  rangeCandles[44] = candle(44, { open: 107.2, close: 110, high: 110.2, low: 107, volume: 300 });
  rangeCandles[45] = candle(45, { open: 110, close: 112, high: 112.2, low: 109.8, volume: 300 });
  rangeCandles[46] = candle(46, { open: 112, close: 112, high: 112.2, low: 111.8 });
  rangeCandles[47] = candle(47, { open: 112, close: 112, high: 112.2, low: 111.8 });
  const executionCandles = Array.from({ length: 21 }, (_, index) =>
    candle(index, {
      open: 112 + index * 0.3,
      close: 112.3 + index * 0.3,
      high: 112.5 + index * 0.3,
      low: 112 + index * 0.3,
      volume: index === 20 ? lastVolume : 100
    })
  );
  return { rangeCandles, executionCandles };
}

describe("min/max liquidity and OB buffer strategy", () => {
  it("requires a sweep to reclaim the MIN level before it is considered swept", () => {
    const zone = { kind: "MIN", price: 100, low: 99, high: 101 } as const;
    expect(
      detectLiquiditySweep(
        [candle(0, { low: 98, close: 101, high: 102 })],
        zone
      )
    ).toBe(true);
    expect(
      detectLiquiditySweep(
        [candle(0, { low: 98, close: 98.5, high: 99.5 })],
        zone
      )
    ).toBe(false);
  });

  it("detects bullish and bearish change of character on the lower timeframe", () => {
    const bullish = [
      candle(0, { high: 105, close: 104, low: 102 }),
      candle(1, { high: 105, close: 104, low: 102 }),
      candle(2, { high: 104, close: 103, low: 101 }),
      candle(3, { high: 107, close: 106, low: 103 })
    ];
    const bearish = [
      candle(0, { low: 95, close: 96, high: 98 }),
      candle(1, { low: 95, close: 96, high: 98 }),
      candle(2, { low: 96, close: 97, high: 99 }),
      candle(3, { low: 93, close: 94, high: 96 })
    ];
    expect(detectChangeOfCharacter(bullish, "bullish")).toBe(true);
    expect(detectChangeOfCharacter(bearish, "bearish")).toBe(true);
    expect(detectChangeOfCharacter(bullish, "bearish")).toBe(false);
  });

  it("protects breakeven at TP1 or when R reaches 1.0", () => {
    expect(
      shouldProtectBreakeven({
        direction: "long",
        entryPrice: 100,
        stopLoss: 98,
        tp1: 104,
        currentPrice: 104
      })
    ).toBe(true);
    expect(
      shouldProtectBreakeven({
        direction: "long",
        entryPrice: 100,
        stopLoss: 98,
        tp1: 105,
        currentPrice: 102
      })
    ).toBe(true);
    expect(
      shouldProtectBreakeven({
        direction: "short",
        entryPrice: 100,
        stopLoss: 102,
        tp1: 96,
        currentPrice: 98
      })
    ).toBe(true);
    expect(
      shouldProtectBreakeven({
        direction: "long",
        entryPrice: 100,
        stopLoss: 98,
        tp1: 105,
        currentPrice: 100.5
      })
    ).toBe(false);
  });

  it("keeps the FSM in pre-alert until sweep and CHOCH are both confirmed", () => {
    const rangeCandles = Array.from({ length: 48 }, (_, index) =>
      candle(index, {
        high: 104 + (index % 3) * 0.1,
        low: 96 - (index % 2) * 0.1,
        close: 100
      })
    );
    const executionCandles = [
      candle(0, { low: 95, close: 99, high: 101 }),
      candle(1, { low: 98, close: 100, high: 103 }),
      candle(2, { low: 99, close: 101, high: 104 }),
      candle(3, { low: 100, close: 102, high: 105 })
    ];
    const evaluation = analyzeMinMaxLiquidityOb({
      rangeCandles,
      executionCandles,
      pointsDelta: 0.05,
      htf: { price: 80, ema200: 100, trend: "bearish" }
    });
    expect(["SETUP_REVERSAL", "PRE_ALERT_MIN", "PRE_ALERT_MAX"]).toContain(evaluation.state);
  });

  it("filters Min/Max breakouts against 1H EMA200 and RVOL", () => {
    const { rangeCandles, executionCandles } = breakoutFixture();
    const base = {
      rangeCandles,
      executionCandles,
      pointsDelta: 4,
      htf: { price: 120, ema200: 100, trend: "bullish" as const }
    };
    expect(analyzeMinMaxLiquidityOb(base)).toMatchObject({
      state: "SETUP_BREAKOUT",
      trade: { direction: "long" }
    });
    expect(analyzeMinMaxLiquidityOb({
      ...base,
      htf: { price: 90, ema200: 100, trend: "bearish" }
    })).toMatchObject({
      state: "FILTERED_SKIP",
      reason: "Counter-trend 1H EMA200"
    });
    expect(analyzeMinMaxLiquidityOb({
      ...base,
      executionCandles: breakoutFixture(50).executionCandles
    })).toMatchObject({
      state: "FILTERED_SKIP",
      reason: "Entry RVOL ниже 0.8"
    });
  });

  it("uses structural anti-noise stop distance for Min/Max trades", () => {
    const { rangeCandles, executionCandles } = breakoutFixture();
    const evaluation = analyzeMinMaxLiquidityOb({
      rangeCandles,
      executionCandles,
      pointsDelta: 4,
      htf: { price: 120, ema200: 100, trend: "bullish" }
    });
    const trade = evaluation.trade!;
    expect((trade.entryPrice - trade.stopLoss) / trade.entryPrice).toBeGreaterThanOrEqual(0.008);
    expect(trade.entryPrice - trade.stopLoss).toBeGreaterThanOrEqual(
      Math.abs(trade.entryPrice - 108) + trade.entryPrice * 0.0035
    );
  });
});
