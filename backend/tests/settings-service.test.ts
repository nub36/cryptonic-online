import { describe, expect, it } from "vitest";
import { TerminalDatabase } from "../src/database/database.js";
import { SettingsService } from "../src/settings-service.js";
import type { TerminalSettings } from "../src/types.js";

function defaults(): TerminalSettings {
  return {
    mode: "scalp",
    enabledExchanges: ["binance"],
    analysisTimeframes: ["5m", "15m"],
    maxTrackedSymbols: 100,
    min24hVolumeUsdt: 10_000_000,
    volumeSpikePercent: 180,
    priceImpulsePercent: 1.8,
    impulseCandles: 3,
    signalCooldownMinutes: 45,
    minLiquidationUsdt: 50_000,
    liquidationCascadeCount: 5,
    liquidationCascadeWindowSeconds: 60
  };
}

describe("settings service", () => {
  it("normalizes legacy settings to the scalp profile", () => {
    const database = new TerminalDatabase(":memory:");
    const service = new SettingsService(
      { ...defaults(), signalCooldownMinutes: 15 },
      database
    );

    expect(service.get().mode).toBe("scalp");
    expect(service.get().analysisTimeframes).toEqual(["5m"]);
    expect(service.get().signalCooldownMinutes).toBe(45);
    expect(service.get().minLiquidationUsdt).toBe(0);
    database.close();
  });

  it("switches to compatible swing timeframes", () => {
    const database = new TerminalDatabase(":memory:");
    const service = new SettingsService(defaults(), database);
    const updated = service.update({ mode: "swing" });

    expect(updated.mode).toBe("swing");
    expect(updated.analysisTimeframes).toEqual(["15m", "1h"]);
    expect(updated.signalCooldownMinutes).toBe(45);
    database.close();
  });
});
