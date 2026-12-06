import { describe, expect, it } from "vitest";
import { getPriceScaleFormat, sanitizeCandles } from "../src/lib/candle-data";
import { formatPrice, formatRelativeTime } from "../src/lib/format";
import type { Candle } from "../src/types";

function candle(overrides: Partial<Candle> = {}): Candle {
  return {
    time: 60,
    open: 0.000018,
    high: 0.000019,
    low: 0.000017,
    close: 0.00001842,
    volume: 1_000,
    ...overrides
  };
}

describe("candle chart data", () => {
  it("filters invalid rows, keeps the latest duplicate and sorts strictly ascending", () => {
    const candles = sanitizeCandles([
      candle({ time: 120, close: 0.00002 }),
      candle({ time: 60 }),
      candle({ time: 120, close: 0.000025 }),
      candle({ time: -1 }),
      candle({ time: 180, close: Number.NaN }),
      candle({ time: 240, high: Number.POSITIVE_INFINITY })
    ]);

    expect(candles.map((item) => item.time)).toEqual([60, 120]);
    expect(candles[1]?.close).toBe(0.000025);
  });

  it("uses up to eight decimals for low-priced assets", () => {
    expect(getPriceScaleFormat([candle()])).toEqual({ precision: 8, minMove: 0.00000001 });
    expect(formatPrice(0.00001842)).toBe("0.00001842");
    expect(formatPrice(0.001234567)).toBe("0.001235");
    expect(formatPrice(0.123456)).toBe("0.1235");
    expect(formatPrice(12.345)).toBe("12.35");
    expect(formatPrice(1234.5)).toBe("1,234.50");
    expect(formatRelativeTime(1_000, 16_000)).toBe("15 сек назад");
  });
});
