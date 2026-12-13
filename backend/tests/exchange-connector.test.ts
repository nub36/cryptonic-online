import { describe, expect, it } from "vitest";
import { findExchangeMarket } from "../src/exchange-connectors/exchange-connector.js";

describe("exchange market lookup", () => {
  it("uses cached markets and survives delisted symbols", () => {
    const cached = { base: "BTC", quote: "USDT", active: true };
    expect(findExchangeMarket({ "BTC/USDT": cached }, "BTC/USDT", () => {
      throw new Error("should not run");
    })).toBe(cached);
    expect(
      findExchangeMarket({}, "AXSBIDR", () => {
        throw new Error("BadSymbol: binance does not have market symbol AXSBIDR");
      })
    ).toBeUndefined();
  });
});
