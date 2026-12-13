import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registerApiRoutes } from "../src/api-routes/api-routes.js";
import { TerminalDatabase } from "../src/database/database.js";
import type { MarketDataService } from "../src/market-data/market-data-service.js";
import { SettingsService } from "../src/settings-service.js";
import type { TerminalSettings, TradingSignal } from "../src/types.js";

function settings(): TerminalSettings {
  return {
    mode: "scalp",
    enabledExchanges: ["binance"],
    analysisTimeframes: ["1m", "5m"],
    maxTrackedSymbols: 100,
    min24hVolumeUsdt: 0,
    volumeSpikePercent: 180,
    priceImpulsePercent: 1.8,
    impulseCandles: 3,
    signalCooldownMinutes: 45,
    minLiquidationUsdt: 0,
    liquidationCascadeCount: 3,
    liquidationCascadeWindowSeconds: 60
  };
}

function signal(overrides: Partial<TradingSignal> = {}): TradingSignal {
  const createdAt = Date.parse("2026-02-01T12:00:00.000Z");
  return {
    id: "signal-scalp",
    createdAt,
    updatedAt: createdAt,
    exchange: "binance",
    symbol: "BTC/USDT",
    timeframe: "5m",
    mode: "scalp",
    direction: "pump",
    type: "pump",
    detectorType: "volume_price",
    strategy: "bollinger_breakout",
    priority: "high",
    confidence: 91,
    entryPrice: 100,
    stopLoss: 98,
    tp1: 103,
    tp2: 105,
    tp3: 108,
    atr: 1.5,
    rvol: 3.8,
    volumeRatio: 3.8,
    candleBodyRatio: 74,
    btcTrend: "bullish",
    liquidationVolume60s: 42_000,
    maePercent: 0.7,
    mfePercent: 3.4,
    durationMinutes: 18,
    expiresAt: createdAt + 30 * 60_000,
    priceChangePercent: 2.8,
    status: "tp1_hit",
    tpHit: 1,
    metadata: { source: "api-test" },
    ...overrides
  };
}

describe("signal API", () => {
  const cleanup: Array<() => void | Promise<void>> = [];

  afterEach(async () => {
    for (const close of cleanup.splice(0)) await close();
  });

  it("exports filtered CSV telemetry and keeps signal detail routes available", async () => {
    const database = new TerminalDatabase(":memory:");
    database.insertSignal(signal());
    database.insertSignal(
      signal({
        id: "signal-swing",
        symbol: "ETH/USDT",
        mode: "swing",
        timeframe: "15m",
        direction: "dump",
        type: "dump",
        strategy: "smc_sniper",
        createdAt: Date.parse("2026-02-02T12:00:00.000Z")
      })
    );
    database.insertLiquidation({
      id: "liquidation-small",
      createdAt: 1_000,
      timestamp: 1_000,
      exchange: "Binance Futures",
      symbol: "BTC/USDT",
      side: "long",
      price: 100_000,
      quantity: 0.1,
      qty: 0.1,
      notionalUsdt: 10_000,
      usdValue: 10_000
    });
    database.insertLiquidation({
      id: "liquidation-whale",
      createdAt: 2_000,
      timestamp: 2_000,
      exchange: "Binance Futures",
      symbol: "ETH/USDT",
      side: "short",
      price: 4_000,
      quantity: 10,
      qty: 10,
      notionalUsdt: 40_000,
      usdValue: 40_000
    });

    const marketData = {
      listMarkets: () => [],
      getCandles: async () => [
        {
          time: 60,
          open: 0.000018,
          high: 0.000019,
          low: 0.000017,
          close: 0.00001842,
          volume: 1_000
        }
      ]
    } as unknown as MarketDataService;
    let subscribedEndpoint: string | undefined;
    let unsubscribedEndpoint: string | undefined;
    const pushApi = {
      getPublicKey: () => "test-vapid-public-key",
      subscribe: (subscription: { endpoint: string }) => {
        subscribedEndpoint = subscription.endpoint;
      },
      unsubscribe: (endpoint: string) => {
        unsubscribedEndpoint = endpoint;
      }
    };
    const app = Fastify();
    registerApiRoutes(
      app,
      database,
      marketData,
      new SettingsService(settings(), database),
      undefined,
      pushApi
    );
    cleanup.push(async () => {
      await app.close();
      database.close();
    });
    await app.ready();

    const klinesResponse = await app.inject({
      method: "GET",
      url: "/api/klines?exchange=binance&symbol=PEPE%2FUSDT&timeframe=1m&limit=300"
    });
    expect(klinesResponse.statusCode).toBe(200);
    expect(klinesResponse.json()).toMatchObject({
      data: [{ time: 60, close: 0.00001842 }]
    });

    const legacyCandlesResponse = await app.inject({
      method: "GET",
      url: "/api/candles?exchange=binance&symbol=PEPE%2FUSDT&timeframe=1m"
    });
    expect(legacyCandlesResponse.statusCode).toBe(200);

    const liquidationsResponse = await app.inject({
      method: "GET",
      url: "/api/liquidations?limit=10&min_usd=25000"
    });
    expect(liquidationsResponse.statusCode).toBe(200);
    expect(liquidationsResponse.json()).toMatchObject({
      data: [{ id: "liquidation-whale", usdValue: 40_000, exchange: "Binance Futures" }]
    });

    const allLiquidationsResponse = await app.inject({
      method: "GET",
      url: "/api/liquidations?limit=10"
    });
    expect(allLiquidationsResponse.statusCode).toBe(200);
    expect(allLiquidationsResponse.json().data).toHaveLength(2);

    const publicKeyResponse = await app.inject({
      method: "GET",
      url: "/api/push/vapid-public-key"
    });
    expect(publicKeyResponse.statusCode).toBe(200);
    expect(publicKeyResponse.json()).toEqual({
      data: { publicKey: "test-vapid-public-key" }
    });

    const publicKeyAliasResponse = await app.inject({
      method: "GET",
      url: "/api/push/public-key"
    });
    expect(publicKeyAliasResponse.statusCode).toBe(200);
    expect(publicKeyAliasResponse.json()).toEqual({
      data: { publicKey: "test-vapid-public-key" }
    });

    const subscribeResponse = await app.inject({
      method: "POST",
      url: "/api/push/subscribe",
      payload: {
        endpoint: "https://push.example.test/sub-1",
        expirationTime: null,
        keys: { p256dh: "public-key-for-web-push", auth: "auth-key-for-web-push" }
      }
    });
    expect(subscribeResponse.statusCode).toBe(200);
    expect(subscribedEndpoint).toBe("https://push.example.test/sub-1");

    const unsubscribeResponse = await app.inject({
      method: "POST",
      url: "/api/push/unsubscribe",
      payload: { endpoint: "https://push.example.test/sub-1" }
    });
    expect(unsubscribeResponse.statusCode).toBe(200);
    expect(unsubscribedEndpoint).toBe("https://push.example.test/sub-1");

    const exportResponse = await app.inject({
      method: "GET",
      url: "/api/signals/export?format=csv&type=pump&mode=scalp&strategy=bollinger_breakout"
    });
    expect(exportResponse.statusCode).toBe(200);
    expect(exportResponse.headers["content-type"]).toContain("text/csv");
    expect(exportResponse.headers["content-disposition"]).toMatch(/attachment; filename="cryptonic-signals-/);
    expect(exportResponse.body).toContain("mode,type,detector_type,strategy");
    expect(exportResponse.body).toContain("BTC/USDT");
    expect(exportResponse.body).not.toContain("ETH/USDT");

    const detailResponse = await app.inject({
      method: "GET",
      url: "/api/signals/signal-scalp"
    });
    expect(detailResponse.statusCode).toBe(200);
    expect(detailResponse.json()).toMatchObject({
      data: {
        id: "signal-scalp",
        type: "pump",
        mode: "scalp",
        strategy: "bollinger_breakout"
      }
    });

    const statsResponse = await app.inject({
      method: "GET",
      url: "/api/stats?mode=swing&type=dump&strategy=smc_sniper"
    });
    expect(statsResponse.statusCode).toBe(200);
    expect(statsResponse.json()).toMatchObject({
      data: { total: 1, averageMaePercent: 0.7, averageMfePercent: 3.4 }
    });
  });
});
