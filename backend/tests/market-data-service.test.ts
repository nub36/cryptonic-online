import { describe, expect, it, vi } from "vitest";
import type { ExchangeManager } from "../src/exchange-connectors/exchange-manager.js";
import { MarketDataService } from "../src/market-data/market-data-service.js";
import type { TerminalDatabase } from "../src/database/database.js";
import type { SignalEngine } from "../src/signal-engine/signal-engine.js";
import type { SettingsService } from "../src/settings-service.js";
import type { Candle, HtfTrendContext, MarketSnapshot } from "../src/types.js";

function candles(count: number, price = 100): Candle[] {
  return Array.from({ length: count }, (_, index) => ({
    time: (index + 1) * 900,
    open: price,
    high: price + 0.1,
    low: price - 0.1,
    close: price,
    volume: 100
  }));
}

const snapshot: MarketSnapshot = {
  exchange: "binance",
  symbol: "BTC/USDT",
  base: "BTC",
  quote: "USDT",
  lastPrice: 100,
  priceChangePercent24h: 0,
  quoteVolume24h: 1_000_000,
  spreadBps: 1,
  timestamp: Date.now()
};

type HtfTrendAccessor = {
  getHtfTrend(snapshot: MarketSnapshot): Promise<HtfTrendContext | undefined>;
};

describe("MarketDataService HTF trend", () => {
  it("falls back to 15m EMA200 when 1h history is unavailable", async () => {
    const getCandles = vi.fn(async (
      _exchange: string,
      _symbol: string,
      timeframe: string
    ): Promise<Candle[]> => timeframe === "1h" ? [] : candles(220));
    const service = new MarketDataService(
      { getCandles } as unknown as ExchangeManager,
      {} as TerminalDatabase,
      {} as SignalEngine,
      {} as SettingsService,
      vi.fn()
    );

    const trend = await (service as unknown as HtfTrendAccessor).getHtfTrend(snapshot);

    expect(trend).toMatchObject({ timeframe: "15m", fallback: true, trend: "neutral" });
    expect(getCandles).toHaveBeenCalledWith(expect.any(String), expect.any(String), "15m", 220);
  });

  it("uses 1h EMA200 when enough history is available", async () => {
    const getCandles = vi.fn(async (
      _exchange: string,
      _symbol: string,
      timeframe: string
    ): Promise<Candle[]> => timeframe === "1h" ? candles(220, 110) : []);
    const service = new MarketDataService(
      { getCandles } as unknown as ExchangeManager,
      {} as TerminalDatabase,
      {} as SignalEngine,
      {} as SettingsService,
      vi.fn()
    );

    const trend = await (service as unknown as HtfTrendAccessor).getHtfTrend(snapshot);

    expect(trend).toMatchObject({ timeframe: "1h", fallback: false, trend: "neutral" });
    expect(getCandles).toHaveBeenCalledWith(expect.any(String), expect.any(String), "1h", 220);
  });
});
