import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { TerminalDatabase } from "../database/database.js";
import type { MarketDataService } from "../market-data/market-data-service.js";
import type { SettingsService } from "../settings-service.js";
import type { ExchangeName, SignalStatus, Timeframe } from "../types.js";

const exchanges = ["binance", "kucoin", "gateio", "bingx"] as const;
const timeframes = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;

const settingsPatchSchema = z.object({
  enabledExchanges: z.array(z.enum(exchanges)).min(1).optional(),
  analysisTimeframes: z.array(z.enum(timeframes)).min(1).optional(),
  maxTrackedSymbols: z.number().int().min(1).max(250).optional(),
  min24hVolumeUsdt: z.number().min(0).optional(),
  volumeSpikePercent: z.number().min(100).optional(),
  priceImpulsePercent: z.number().min(0.1).optional(),
  impulseCandles: z.number().int().min(1).max(20).optional(),
  signalCooldownMinutes: z.number().int().min(1).optional(),
  minLiquidationUsdt: z.number().min(0).optional(),
  liquidationCascadeCount: z.number().int().min(2).optional(),
  liquidationCascadeWindowSeconds: z.number().int().min(5).optional()
});

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

export function registerApiRoutes(
  app: FastifyInstance,
  database: TerminalDatabase,
  marketData: MarketDataService,
  settingsService: SettingsService,
  onSettingsUpdate?: (settings: ReturnType<SettingsService["get"]>) => void
): void {
  app.get("/api/health", async () => ({
    status: "ok",
    timestamp: Date.now(),
    uptime: Math.round(process.uptime())
  }));

  app.get("/api/markets", async (request) => {
    const query = request.query as Record<string, string | undefined>;
    return {
      data: marketData.listMarkets({
        exchange: query.exchange as ExchangeName | undefined,
        min24hVolumeUsdt: query.min24hVolumeUsdt ? Number(query.min24hVolumeUsdt) : undefined,
        minVolatilityPercent: query.minVolatilityPercent
          ? Number(query.minVolatilityPercent)
          : undefined,
        search: query.search,
        limit: query.limit ? Number(query.limit) : 100
      })
    };
  });

  app.get("/api/candles", async (request) => {
    const query = request.query as Record<string, string | undefined>;
    if (!query.exchange || !query.symbol || !query.timeframe) {
      throw httpError(400, "exchange, symbol and timeframe are required");
    }
    if (!exchanges.includes(query.exchange as ExchangeName)) {
      throw httpError(400, "Unsupported exchange");
    }
    if (!timeframes.includes(query.timeframe as Timeframe)) {
      throw httpError(400, "Unsupported timeframe");
    }
    const candles = await marketData.getCandles(
      query.exchange as ExchangeName,
      query.symbol,
      query.timeframe as Timeframe,
      query.limit ? Number(query.limit) : 120
    );
    return { data: candles };
  });

  app.get("/api/signals", async (request) => {
    const query = request.query as Record<string, string | undefined>;
    return {
      data: database.listSignals({
        limit: query.limit ? Number(query.limit) : 100,
        offset: query.offset ? Number(query.offset) : 0,
        exchange: query.exchange,
        symbol: query.symbol,
        direction: query.direction,
        status: query.status as SignalStatus | undefined,
        timeframe: query.timeframe
      })
    };
  });

  app.get("/api/signals/:id", async (request) => {
    const { id } = request.params as { id: string };
    const signal = database.getSignal(id);
    if (!signal) throw httpError(404, "Signal not found");
    return { data: signal };
  });

  app.get("/api/stats", async () => ({ data: database.getSignalStats() }));

  app.get("/api/liquidations", async (request) => {
    const query = request.query as Record<string, string | undefined>;
    return {
      data: database.listLiquidations({
        limit: query.limit ? Number(query.limit) : 100,
        symbol: query.symbol,
        exchange: query.exchange
      })
    };
  });

  app.get("/api/settings", async () => ({ data: settingsService.get() }));

  app.patch("/api/settings", async (request) => {
    const patch = settingsPatchSchema.parse(request.body);
    const settings = settingsService.update(patch);
    onSettingsUpdate?.(settings);
    return { data: settings };
  });
}
