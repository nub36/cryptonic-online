import { describe, expect, it } from "vitest";
import { TerminalDatabase } from "../src/database/database.js";
import {
  PushNotifier,
  buildLiquidationPushPayload,
  buildSignalPushPayload
} from "../src/services/push-notifier.js";
import type { LiquidationEvent, TradingSignal } from "../src/types.js";

function liquidation(): LiquidationEvent {
  return {
    id: "liq-push",
    createdAt: 1_700_000_000_000,
    timestamp: 1_700_000_000_000,
    exchange: "Binance Futures",
    symbol: "BTC/USDT",
    side: "long",
    price: 124_500.25,
    quantity: 1,
    qty: 1,
    notionalUsdt: 124_500,
    usdValue: 124_500
  };
}

function signal(): TradingSignal {
  return {
    id: "signal-push",
    strategy: "smc_sniper",
    symbol: "PEPE/USDT",
    entryPrice: 0.00001842,
    tp1: 0.00002,
    tp2: 0.000025,
    stopLoss: 0.000017
  } as TradingSignal;
}

describe("web push notifier", () => {
  it("builds liquidation and strategy payloads with actionable URLs", () => {
    const liquidationPayload = buildLiquidationPushPayload(
      liquidation(),
      "https://cryptonic.online"
    );
    expect(liquidationPayload.title).toContain("Binance Futures");
    expect(liquidationPayload.title).toContain("$124,500");
    expect(liquidationPayload.body).toBe("BTC/USDT @ 124,500.25");
    expect(liquidationPayload.icon).toBe("/icon-192.png");
    expect(liquidationPayload.badge).toBe("/icon-192.png");
    expect(liquidationPayload.data.url).toContain("symbol=BTC%2FUSDT");

    const smallLiquidationPayload = buildLiquidationPushPayload(
      {
        ...liquidation(),
        id: "liq-small",
        price: 1.23,
        quantity: 1.2,
        qty: 1.2,
        notionalUsdt: 1.48,
        usdValue: 1.48
      },
      "https://cryptonic.online"
    );
    expect(smallLiquidationPayload.title).toContain("$1.48");

    const signalPayload = buildSignalPushPayload(signal(), "https://cryptonic.online");
    expect(signalPayload.title).toContain("Smart Money");
    expect(signalPayload.body).toContain("Entry 0.00001842");
    expect(signalPayload.body).toContain("TP1 0.00002000");
    expect(signalPayload.body).toContain("SL 0.00001700");
    expect(signalPayload.data.url).toContain("source=signal");
  });

  it("persists generated VAPID keys for future restarts", () => {
    const database = new TerminalDatabase(":memory:");
    const notifier = new PushNotifier(database, {
      vapidSubject: "mailto:deploy@cryptonic.online",
      siteUrl: "https://cryptonic.online"
    });
    expect(notifier.getPublicKey()).toBeTruthy();
    expect(database.getSetting("web_push_vapid_public_key")).toBe(notifier.getPublicKey());
    expect(database.getSetting("web_push_vapid_private_key")).toBeTruthy();
    database.close();
  });
});
