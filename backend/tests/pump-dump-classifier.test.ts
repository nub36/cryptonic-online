import { describe, expect, it } from "vitest";
import {
  PumpDumpClassifier,
  evaluate,
  type PumpDumpEvaluationInput
} from "../src/market-data/pump-dump-classifier.js";

const now = Date.parse("2026-12-06T12:00:00.000Z");

function input(overrides: Partial<PumpDumpEvaluationInput> = {}): PumpDumpEvaluationInput {
  return {
    exchange: "binance",
    symbol: "BTC/USDT",
    priceStart: 100,
    priceNow: 105,
    priceHighWindow: 105.2,
    priceLowWindow: 100.1,
    atr14: 1,
    quoteVolumeWindowUsdt: 60_000,
    quoteVolumeBaselineUsdt: 20_000,
    buyRatio: 0.7,
    preReturn1h: 0,
    liquidationLong180sUsdt: 0,
    liquidationShort180sUsdt: 0,
    btcRelativeStrength: false,
    rangeBreakout: true,
    now,
    ...overrides
  };
}

describe("pump-dump classifier", () => {
  it("classifies clean organic growth as PUMP with the institutional score", () => {
    const result = evaluate(input());
    expect(result.eventType).toBe("PUMP");
    expect(result.event?.note).toBe("Органический рост");
    expect(result.threshold).toBeCloseTo(0.03, 5);
    expect(result.rvol).toBe(3);
    expect(result.antiWick).toBe(true);
    expect(result.score).toBeGreaterThan(30);
  });

  it("separates ONDO-style BOUNCE from a normal pump", () => {
    const result = evaluate(input({ preReturn1h: -0.15 }));
    expect(result.eventType).toBe("BOUNCE");
    expect(result.event?.note).toBe("Отскок после пролива");
  });

  it("classifies a post-pump decline as PULLBACK, not DUMP", () => {
    const result = evaluate(input({
      priceNow: 95,
      priceHighWindow: 100.1,
      priceLowWindow: 94.8,
      buyRatio: 0.3,
      preReturn1h: 0.25
    }));
    expect(result.eventType).toBe("PULLBACK");
    expect(result.event?.note).toBe("Откат к тренду");
  });

  it("uses short liquidation fuel for SQUEEZE_PUMP", () => {
    const result = evaluate(input({ liquidationShort180sUsdt: 25_000 }));
    expect(result.eventType).toBe("SQUEEZE_PUMP");
    expect(result.hasLiquidation).toBe(true);
  });

  it("uses long liquidation fuel for CASCADE_DUMP", () => {
    const result = evaluate(input({
      priceNow: 95,
      priceHighWindow: 100.1,
      priceLowWindow: 94.8,
      buyRatio: 0.3,
      liquidationLong180sUsdt: 25_000
    }));
    expect(result.eventType).toBe("CASCADE_DUMP");
  });

  it("suppresses duplicate alerts unless price moves at least 3% again", () => {
    const classifier = new PumpDumpClassifier();
    expect(classifier.evaluate(input()).event).toBeDefined();
    const duplicate = classifier.evaluate(input({ now: now + 1_000, priceNow: 105.1 }));
    expect(duplicate.event).toBeUndefined();
    expect(duplicate.suppressed).toBe(true);
    const earlyRepeat = classifier.evaluate(input({ now: now + 2_000, priceNow: 108.2 }));
    expect(earlyRepeat.event).toBeDefined();
  });

  it("rejects low-volume and weak anti-wick moves", () => {
    expect(evaluate(input({ quoteVolumeWindowUsdt: 49_999 })).event).toBeUndefined();
    expect(evaluate(input({ priceNow: 103.5, priceHighWindow: 105.2 })).event).toBeUndefined();
  });
});
