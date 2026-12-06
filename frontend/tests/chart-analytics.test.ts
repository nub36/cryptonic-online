import { describe, expect, it } from "vitest";
import {
  calculateBollingerBands,
  calculateEmaSeries,
  calculateFibonacciLevels,
  calculateRsiSeries,
  findFairValueGaps,
  findOrderBlocks,
  findSmcSignalZones
} from "../src/charts/chart-analytics";
import type { Candle } from "../src/types";

function candle(index: number, overrides: Partial<Candle> = {}): Candle {
  const close = 100;
  return {
    time: (index + 1) * 60_000,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 100,
    ...overrides
  };
}

describe("chart analytics", () => {
  it("calculates EMA and Bollinger Bands", () => {
    const candles = Array.from({ length: 25 }, (_, index) => candle(index));
    const ema = calculateEmaSeries(candles, 20);
    const bands = calculateBollingerBands(candles, 20, 2);

    expect(ema).toHaveLength(6);
    expect(ema.every((point) => point.value === 100)).toBe(true);
    expect(bands.upper).toHaveLength(6);
    expect(bands.upper.at(-1)?.value).toBe(100);
    expect(bands.middle.at(-1)?.value).toBe(100);
    expect(bands.lower.at(-1)?.value).toBe(100);
  });

  it("calculates Wilder RSI for rising and falling markets", () => {
    const rising = Array.from({ length: 18 }, (_, index) =>
      candle(index, { open: 100 + index, close: 101 + index, high: 102 + index, low: 99 + index })
    );
    const falling = Array.from({ length: 18 }, (_, index) =>
      candle(index, { open: 101 - index, close: 100 - index, high: 102 - index, low: 99 - index })
    );

    expect(calculateRsiSeries(rising, 14).at(-1)?.value).toBe(100);
    expect(calculateRsiSeries(falling, 14).at(-1)?.value).toBe(0);
  });

  it("detects bullish and bearish three-candle fair value gaps", () => {
    const bullish = [
      candle(0, { high: 99, low: 97, open: 98, close: 98.5 }),
      candle(1, { high: 100, low: 98.5, open: 98.5, close: 100 }),
      candle(2, { high: 103, low: 101, open: 101, close: 103 })
    ];
    const bearish = [
      candle(0, { high: 103, low: 101, open: 102, close: 101.5 }),
      candle(1, { high: 101.5, low: 99, open: 101.5, close: 99 }),
      candle(2, { high: 99, low: 96, open: 99, close: 96 })
    ];

    expect(findFairValueGaps(bullish)[0]).toMatchObject({
      kind: "bullish",
      low: 99,
      high: 101,
      source: "fvg"
    });
    expect(findFairValueGaps(bearish)[0]).toMatchObject({
      kind: "bearish",
      low: 99,
      high: 101,
      source: "fvg"
    });
  });

  it("finds the last opposite candle before a bullish impulse breakout", () => {
    const candles = [
      candle(0, { open: 100, close: 100.1, high: 100.3, low: 99.8 }),
      candle(1, { open: 100, close: 100.1, high: 100.3, low: 99.8 }),
      candle(2, { open: 100, close: 100.1, high: 100.3, low: 99.8 }),
      candle(3, { open: 100, close: 100.1, high: 100.3, low: 99.8 }),
      candle(4, { open: 99.2, close: 98.4, high: 99.3, low: 98.2 }),
      candle(5, { open: 99, close: 99.1, high: 99.2, low: 98.8 }),
      candle(6, { open: 99, close: 99.1, high: 99.2, low: 98.8 }),
      candle(7, { open: 99, close: 99.1, high: 99.2, low: 98.8 }),
      candle(8, { open: 99.2, close: 103, high: 103.2, low: 99.1 }),
      candle(9, { open: 103, close: 103.1, high: 103.3, low: 102.8 })
    ];

    const blocks = findOrderBlocks(candles, 3);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({
      kind: "bullish",
      source: "order_block",
      label: "BULL OB",
      startTime: candles[4].time,
      low: 98.2,
      high: 99.2
    });
  });

  it("detects a two-candle movement and closes a mitigated block", () => {
    const candles = [
      candle(0, { open: 100, close: 100, high: 100.3, low: 99.8 }),
      candle(1, { open: 100, close: 100, high: 100.3, low: 99.8 }),
      candle(2, { open: 99.4, close: 98.8, high: 99.5, low: 98.6 }),
      candle(3, { open: 99.5, close: 100.5, high: 100.7, low: 99.4 }),
      candle(4, { open: 100.5, close: 102, high: 102.2, low: 100.4 }),
      candle(5, { open: 100, close: 100, high: 100.2, low: 99.2 }),
      candle(6, { open: 100, close: 100, high: 100.1, low: 99.9 }),
      candle(7, { open: 100, close: 100, high: 100.1, low: 99.9 }),
      candle(8, { open: 100, close: 100, high: 100.1, low: 99.9 })
    ];

    const blocks = findOrderBlocks(candles);
    expect(blocks[0]).toMatchObject({
      kind: "bullish",
      source: "order_block",
      startTime: candles[2].time,
      endTime: candles[5].time,
      low: 98.6,
      high: 99.4
    });
  });

  it("calculates Fibonacci retracement levels from local swings", () => {
    const candles = Array.from({ length: 13 }, (_, index) => {
      if (index === 2) return candle(index, { open: 92, close: 91, high: 93, low: 90 });
      if (index === 8) return candle(index, { open: 108, close: 109, high: 110, low: 107 });
      return candle(index, {
        open: 100,
        close: 100,
        high: 104 + Math.sin(index) * 2,
        low: 96 + Math.cos(index) * 2
      });
    });

    const levels = calculateFibonacciLevels(candles);
    expect(levels.map((level) => level.ratio)).toEqual([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
    expect(levels[0]?.price).toBe(90);
    expect(levels.find((level) => level.ratio === 0.618)?.price).toBeCloseTo(102.36, 5);
    expect(levels.at(-1)?.price).toBe(110);
  });

  it("uses SMC signal metadata coordinates instead of recomputing chart zones", () => {
    const candles = Array.from({ length: 4 }, (_, index) => candle(index));
    const zones = findSmcSignalZones({
      id: "smc-1",
      type: "pump",
      metadata: {
        orderBlock: { low: 98.2, high: 99.4, startTime: candles[1].time },
        fairValueGap: { low: 100.2, high: 100.8, startTime: candles[2].time }
      }
    }, candles);

    expect(zones).toHaveLength(2);
    expect(zones[0]).toMatchObject({
      id: "signal-smc-1-order_block",
      source: "order_block",
      kind: "bullish",
      low: 98.2,
      high: 99.4,
      startTime: candles[1].time,
      endTime: candles[3].time
    });
    expect(zones[1]).toMatchObject({
      id: "signal-smc-1-fvg",
      source: "fvg",
      kind: "bullish",
      low: 100.2,
      high: 100.8,
      startTime: candles[2].time
    });
  });
});
