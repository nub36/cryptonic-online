import { describe, expect, it, vi } from "vitest";
import {
  LiquidationTracker,
  mapBinanceLiquidationSide,
  normalizeLiquidationSymbol
} from "../src/liquidation-tracker/liquidation-tracker.js";
import type { TerminalDatabase } from "../src/database/database.js";
import type { LiquidationEvent } from "../src/types.js";

describe("liquidation tracker parsing", () => {
  it("maps Binance forceOrder sides and normalizes symbols", () => {
    expect(mapBinanceLiquidationSide("BUY")).toBe("short");
    expect(mapBinanceLiquidationSide("SELL")).toBe("long");
    expect(mapBinanceLiquidationSide("UNKNOWN")).toBeUndefined();
    expect(normalizeLiquidationSymbol("BTCUSDT")).toBe("BTC/USDT");
    expect(normalizeLiquidationSymbol("btc/usdt")).toBe("BTC/USDT");
  });

  it("persists and broadcasts zero-value liquidations without thresholds", () => {
    const insertLiquidation = vi.fn();
    const onEvent = vi.fn();
    const onCascade = vi.fn();
    const database = { insertLiquidation } as unknown as TerminalDatabase;
    const tracker = new LiquidationTracker(
      database,
      { cascadeCount: 2, cascadeWindowSeconds: 60, streams: { binance: false, bybit: false, okx: false } },
      onEvent,
      onCascade
    );
    const accept = (tracker as unknown as {
      accept(input: {
        exchange: string;
        symbol: string;
        side: "long" | "short";
        price: number;
        quantity: number;
      }): void;
    }).accept.bind(tracker);
    accept({ exchange: "Binance Futures", symbol: "BTCUSDT", side: "short", price: 0, quantity: 0 });

    expect(insertLiquidation).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledTimes(1);
    const event = onEvent.mock.calls[0][0] as LiquidationEvent;
    expect(event).toMatchObject({ symbol: "BTC/USDT", side: "short", usdValue: 0 });
    expect(onCascade).not.toHaveBeenCalled();
  });
});
