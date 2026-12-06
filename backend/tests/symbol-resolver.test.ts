import { describe, expect, it } from "vitest";
import {
  buildSymbolCandidates,
  normalizeCandles,
  normalizeSymbol
} from "../src/market-data/symbol-resolver.js";
import type { Candle } from "../src/types.js";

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

describe("symbol resolver", () => {
  it("builds unified and compact ticker candidates for spot and 1000-prefixed markets", () => {
    expect(buildSymbolCandidates("PEPE/USDT")).toEqual([
      "PEPE/USDT",
      "PEPEUSDT",
      "1000PEPE/USDT",
      "1000PEPEUSDT"
    ]);
    expect(buildSymbolCandidates("1000PEPEUSDT")).toContain("1000PEPE/USDT");
    expect(buildSymbolCandidates("1000PEPEUSDT")).toContain("PEPEUSDT");
    expect(buildSymbolCandidates("BTC/USDT")).not.toContain("1000BTC/USDT");
    expect(normalizeSymbol("1000_pepe-usdt")).toBe("1000PEPEUSDT");
  });

  it("removes invalid candles, keeps the last duplicate and sorts by time", () => {
    const candles = normalizeCandles([
      candle({ time: 120, close: 0.00002 }),
      candle({ time: 60 }),
      candle({ time: 120, close: 0.000025 }),
      candle({ time: 0 }),
      candle({ time: 180, close: Number.NaN }),
      candle({ time: 240, volume: -1 })
    ]);

    expect(candles.map((item) => item.time)).toEqual([60, 120]);
    expect(candles[1]?.close).toBe(0.000025);
  });
});
