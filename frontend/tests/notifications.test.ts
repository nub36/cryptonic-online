import { describe, expect, it } from "vitest";
import {
  buildNotificationItems,
  liquidationUsdValue
} from "../src/lib/notifications";
import type {
  ActiveStrategies,
  LiquidationEvent,
  TradingSignal
} from "../src/types";

function signal(overrides: Partial<TradingSignal>): TradingSignal {
  return {
    id: "signal",
    createdAt: 1_000,
    strategy: "smc_sniper",
    ...overrides
  } as TradingSignal;
}

function liquidation(overrides: Partial<LiquidationEvent>): LiquidationEvent {
  return {
    id: "liquidation",
    createdAt: 1_000,
    usdValue: 0,
    notionalUsdt: 0,
    ...overrides
  } as LiquidationEvent;
}

describe("notification center data", () => {
  const activeStrategies: ActiveStrategies = {
    smc_sniper: true,
    bollinger_breakout: false,
    liquidation_reversal: true,
    min_max_liquidity_ob: true
  };

  it("filters disabled strategies and cleared events while keeping every liquidation", () => {
    const items = buildNotificationItems({
      signals: [
        signal({ id: "visible", createdAt: 3_000 }),
        signal({ id: "disabled", createdAt: 4_000, strategy: "bollinger_breakout" }),
        signal({ id: "cleared", createdAt: 900 })
      ],
      liquidations: [
        liquidation({ id: "large", createdAt: 2_000 }),
        liquidation({ id: "small", createdAt: 5_000, usdValue: 10_000, notionalUsdt: 10_000 }),
        liquidation({ id: "old", createdAt: 800 })
      ],
      activeStrategies,
      clearedAt: 950
    });

    expect(items.map((item) => item.id)).toEqual([
      "liquidation:small",
      "signal:visible",
      "liquidation:large"
    ]);
  });

  it("sorts newest first and limits the feed", () => {
    const items = buildNotificationItems({
      signals: [
        signal({ id: "older", createdAt: 1_000 }),
        signal({ id: "newer", createdAt: 3_000, strategy: "liquidation_reversal" })
      ],
      liquidations: [liquidation({ id: "middle", createdAt: 2_000 })],
      activeStrategies,
      limit: 2
    });

    expect(items.map((item) => item.id)).toEqual(["signal:newer", "liquidation:middle"]);
    expect(liquidationUsdValue(liquidation({ usdValue: 75_000 }))).toBe(75_000);
  });
});
