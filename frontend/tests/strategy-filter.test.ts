import { describe, expect, it } from "vitest";
import {
  filterVisibleSignals,
  marketEventTab,
} from "../src/lib/strategy";
import type { ActiveStrategies, TradingSignal } from "../src/types";

const active: ActiveStrategies = {
  smc_sniper: true,
  bollinger_breakout: false,
  liquidation_reversal: true,
  min_max_liquidity_ob: true
};

function signal(id: string, strategy: TradingSignal["strategy"]): TradingSignal {
  return { id, strategy } as TradingSignal;
}

describe("strategy visibility filters", () => {
  it("hides disabled strategy signals without mutating the source list", () => {
    const source = [
      signal("smc", "smc_sniper"),
      signal("bollinger", "bollinger_breakout"),
      signal("liq", "liquidation_reversal")
    ];
    expect(filterVisibleSignals(source, active).map((item) => item.id)).toEqual([
      "smc",
      "liq"
    ]);
    expect(source).toHaveLength(3);
  });

  it("routes classifier events only to the requested tab", () => {
    expect(marketEventTab("PUMP")).toBe("pump");
    expect(marketEventTab("SQUEEZE_PUMP")).toBe("pump");
    expect(marketEventTab("DUMP")).toBe("dump");
    expect(marketEventTab("CASCADE_DUMP")).toBe("dump");
    expect(marketEventTab("BOUNCE")).toBe("all");
    expect(marketEventTab("PULLBACK")).toBe("all");
  });
});
