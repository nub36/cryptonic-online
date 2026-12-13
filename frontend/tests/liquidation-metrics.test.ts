import { describe, expect, it } from "vitest";
import {
  buildHourlyLiquidationBuckets,
  buildLiquidationChartMarkers,
  buildLiquidationLeaders,
  summarizeLiquidations
} from "../src/lib/liquidation-metrics";
import type { LiquidationEvent } from "../src/types";

function liquidation(overrides: Partial<LiquidationEvent> = {}): LiquidationEvent {
  return {
    id: "liq-1",
    createdAt: 1_700_000_000_000,
    timestamp: 1_700_000_000_000,
    exchange: "Binance Futures",
    symbol: "BTC/USDT",
    side: "long",
    price: 100,
    quantity: 1,
    qty: 1,
    notionalUsdt: 10_000,
    usdValue: 10_000,
    ...overrides
  };
}

describe("liquidation metrics", () => {
  it("summarizes long, short and whale flow", () => {
    const summary = summarizeLiquidations([
      liquidation({ side: "long", usdValue: 120_000 }),
      liquidation({ id: "liq-2", side: "short", usdValue: 30_000 })
    ]);
    expect(summary).toMatchObject({
      totalUsd: 150_000,
      longUsd: 120_000,
      shortUsd: 30_000,
      longCount: 1,
      shortCount: 1,
      whaleCount: 1,
      netUsd: -90_000
    });
  });

  it("builds hourly buckets and leaders from recent events", () => {
    const now = 1_700_000_000_000;
    const events = [
      liquidation({ timestamp: now - 1_000, side: "long", symbol: "BTC/USDT", usdValue: 50_000 }),
      liquidation({ id: "liq-2", timestamp: now - 2_000, side: "short", symbol: "ETH/USDT", usdValue: 20_000 })
    ];
    const buckets = buildHourlyLiquidationBuckets(events, 2, now);
    expect(buckets).toHaveLength(2);
    expect(buckets.at(-1)).toMatchObject({ totalUsd: 70_000, longUsd: 50_000, shortUsd: 20_000 });
    expect(buildLiquidationLeaders(events)).toEqual([
      expect.objectContaining({ symbol: "BTC/USDT", totalUsd: 50_000 }),
      expect.objectContaining({ symbol: "ETH/USDT", totalUsd: 20_000 })
    ]);
  });

  it("keeps one compact chart marker per candle bucket", () => {
    const markers = buildLiquidationChartMarkers([
      liquidation({ timestamp: 1_700_000_000_000, usdValue: 10_000 }),
      liquidation({ id: "liq-2", timestamp: 1_700_000_030_000, usdValue: 50_000 })
    ], "BTC/USDT", "binance", "1m");
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ text: "L $50K", shape: "circle" });
  });
});
