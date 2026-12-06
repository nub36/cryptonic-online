import { describe, expect, it } from "vitest";
import {
  calculatePositionSize,
  minMaxStateLabel,
  readMinMaxSignalDetails
} from "../src/lib/min-max";
import type { TradingSignal } from "../src/types";

describe("min/max frontend helpers", () => {
  it("calculates position size, capital usage and minimum leverage", () => {
    const result = calculatePositionSize({
      deposit: 10_000,
      riskPercent: 1,
      entryPrice: 100,
      stopLoss: 98
    });
    expect(result.riskAmount).toBe(100);
    expect(result.quantity).toBe(50);
    expect(result.positionValue).toBe(5_000);
    expect(result.leverage).toBe(1);
  });

  it("parses Min/Max metadata and maps FSM states for the trade card", () => {
    const signal = {
      entryPrice: 100,
      stopLoss: 98,
      tp1: 104,
      tp2: 108,
      tp3: 112,
      metadata: {
        fsmState: "PRE_ALERT_MIN",
        grade: "A++ Prime",
        zone: {
          kind: "MIN",
          price: 99,
          low: 98,
          high: 100,
          bufferLow: 98.5,
          bufferHigh: 99.5,
          startTime: 1,
          endTime: 2
        },
        tradePlan: {
          direction: "long",
          entryPrice: 100,
          stopLoss: 98,
          breakevenStop: 100.1,
          tp1: 104,
          tp2: 108,
          tp3: 112,
          riskReward: 4
        }
      }
    } as unknown as TradingSignal;
    const details = readMinMaxSignalDetails(signal);
    expect(details.zone?.kind).toBe("MIN");
    expect(details.trade?.riskReward).toBe(4);
    expect(minMaxStateLabel("active", details.fsmState)).toBe("PRE_ALERT");
    expect(minMaxStateLabel("breakeven_protected", details.fsmState)).toBe("BREAKEVEN");
  });
});
