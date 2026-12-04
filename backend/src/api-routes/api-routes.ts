import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { TerminalDatabase } from "../database/database.js";
import type { MarketDataService } from "../market-data/market-data-service.js";
import type { SettingsService } from "../settings-service.js";
import type {
  ExchangeName,
  SignalExportFilters,
  SignalStatus,
  Timeframe,
  TradingMode
} from "../types.js";

const exchanges = ["binance", "kucoin", "gateio", "bingx"] as const;
const timeframes = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
const tradingModes = ["scalp", "swing"] as const;
const signalTypes = ["pump", "dump"] as const;
const signalStrategies = ["smc_sniper", "bollinger_breakout", "liquidation_reversal"] as const;
const signalDirections = ["pump", "dump", "liquidation_rebound"] as const;
const signalStatuses = [
  "active",
  "tp1_hit",
  "tp2_hit",
  "sl_hit",
  "expired",
  "closed_tp",
  "closed_sl"
] as const;

const settingsPatchSchema = z.object({
  mode: z.enum(tradingModes).optional(),
  enabledExchanges: z.array(z.enum(exchanges)).min(1).optional(),
  analysisTimeframes: z.array(z.enum(timeframes)).min(1).optional(),
  maxTrackedSymbols: z.number().int().min(1).max(250).optional(),
  min24hVolumeUsdt: z.number().min(0).optional(),
  volumeSpikePercent: z.number().min(100).optional(),
  priceImpulsePercent: z.number().min(0.1).optional(),
  impulseCandles: z.number().int().min(1).max(20).optional(),
  signalCooldownMinutes: z.number().int().min(45).optional(),
  minLiquidationUsdt: z.number().min(0).optional(),
  liquidationCascadeCount: z.number().int().min(2).optional(),
  liquidationCascadeWindowSeconds: z.number().int().min(5).optional()
});

const signalQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  exchange: z.enum(exchanges).optional(),
  symbol: z.string().min(1).optional(),
  direction: z.enum(signalDirections).optional(),
  status: z.enum(signalStatuses).optional(),
  timeframe: z.enum(timeframes).optional(),
  mode: z.enum(tradingModes).optional(),
  type: z.enum(signalTypes).optional(),
  strategy: z.enum(signalStrategies).optional(),
  signalType: z.enum(signalTypes).optional(),
  from: z.string().min(1).optional(),
  to: z.string().min(1).optional()
});

const exportQuerySchema = signalQuerySchema.extend({
  format: z.literal("csv")
});

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

function parseDate(value: string | undefined, field: "from" | "to"): number | undefined {
  if (value === undefined) return undefined;
  const timestamp = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw httpError(400, `Invalid ${field} date; use ISO date or Unix milliseconds`);
  }
  return timestamp;
}

function parseSignalFilters(query: unknown): SignalExportFilters {
  const parsed = signalQuerySchema.parse(query);
  const from = parseDate(parsed.from, "from");
  const to = parseDate(parsed.to, "to");
  if (from !== undefined && to !== undefined && from > to) {
    throw httpError(400, "from must be earlier than or equal to to");
  }
  return {
    from,
    to,
    type: parsed.type ?? parsed.signalType,
    mode: parsed.mode,
    strategy: parsed.strategy
  };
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
    const parsed = signalQuerySchema.parse(request.query);
    const filters = parseSignalFilters(request.query);
    return {
      data: database.listSignals({
        limit: parsed.limit,
        offset: parsed.offset,
        exchange: parsed.exchange,
        symbol: parsed.symbol,
        direction: parsed.direction,
        status: parsed.status as SignalStatus | undefined,
        timeframe: parsed.timeframe,
        mode: parsed.mode as TradingMode | undefined,
        type: parsed.type ?? parsed.signalType,
        strategy: parsed.strategy,
        from: filters.from,
        to: filters.to
      })
    };
  });

  app.get("/api/signals/export", async (request, reply) => {
    exportQuerySchema.parse(request.query);
    const filters = parseSignalFilters(request.query);
    const csv = database.exportSignalsCsv(filters);
    const filename = `cryptonic-signals-${new Date().toISOString().slice(0, 10)}.csv`;
    return reply
      .header("Content-Type", "text/csv; charset=utf-8")
      .header("Content-Disposition", `attachment; filename="${filename}"`)
      .send(`\uFEFF${csv}`);
  });

  app.get("/api/signals/:id", async (request) => {
    const { id } = request.params as { id: string };
    const signal = database.getSignal(id);
    if (!signal) throw httpError(404, "Signal not found");
    return { data: signal };
  });

  app.get("/api/stats", async (request) => ({
    data: database.getSignalStats(parseSignalFilters(request.query))
  }));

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
