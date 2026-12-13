import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { isSafePushEndpoint } from "../security.js";
import type { TerminalDatabase } from "../database/database.js";
import type { MarketDataService } from "../market-data/market-data-service.js";
import type { SettingsService } from "../settings-service.js";
import type {
  SignalExportFilters,
  SignalStatus,
  TradingMode,
  WebPushSubscription
} from "../types.js";

const exchanges = ["binance", "kucoin", "gateio", "bingx"] as const;
const timeframes = ["1m", "5m", "15m", "1h", "4h", "1d"] as const;
const tradingModes = ["scalp", "swing"] as const;
const signalTypes = ["pump", "dump"] as const;
const signalStrategies = [
  "smc_sniper",
  "bollinger_breakout",
  "liquidation_reversal",
  "min_max_liquidity_ob"
] as const;
const signalDirections = ["pump", "dump", "liquidation_rebound"] as const;
const signalStatuses = [
  "active",
  "breakeven_protected",
  "tp1_hit",
  "tp2_hit",
  "sl_hit",
  "expired",
  "closed_tp",
  "closed_sl"
] as const;

const symbolSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9/:._-]+$/);
const signalIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9:_-]+$/);
const signalParamsSchema = z.object({ id: signalIdSchema }).strict();
const dateFilterSchema = z.string().trim().min(1).max(64);

const settingsPatchSchema = z
  .object({
    mode: z.enum(tradingModes).optional(),
    enabledExchanges: z.array(z.enum(exchanges)).min(1).max(exchanges.length).optional(),
    analysisTimeframes: z.array(z.enum(timeframes)).min(1).max(timeframes.length).optional(),
    maxTrackedSymbols: z.number().int().min(1).max(250).optional(),
    min24hVolumeUsdt: z.number().min(0).max(1e15).optional(),
    volumeSpikePercent: z.number().min(100).max(10_000).optional(),
    priceImpulsePercent: z.number().min(0.1).max(100).optional(),
    impulseCandles: z.number().int().min(1).max(20).optional(),
    signalCooldownMinutes: z.number().int().min(45).max(10_080).optional(),
    minLiquidationUsdt: z.number().min(0).max(1e12).optional(),
    liquidationCascadeCount: z.number().int().min(2).max(100).optional(),
    liquidationCascadeWindowSeconds: z.number().int().min(5).max(86_400).optional()
  })
  .strict();

const marketQuerySchema = z.object({
  exchange: z.enum(exchanges).optional(),
  min24hVolumeUsdt: z.coerce.number().min(0).max(1e15).optional(),
  minVolatilityPercent: z.coerce.number().min(0).max(10_000).optional(),
  search: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(250).default(100)
});

const signalQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  exchange: z.enum(exchanges).optional(),
  symbol: symbolSchema.optional(),
  direction: z.enum(signalDirections).optional(),
  status: z.enum(signalStatuses).optional(),
  timeframe: z.enum(timeframes).optional(),
  mode: z.enum(tradingModes).optional(),
  type: z.enum(signalTypes).optional(),
  strategy: z.enum(signalStrategies).optional(),
  signalType: z.enum(signalTypes).optional(),
  from: dateFilterSchema.optional(),
  to: dateFilterSchema.optional()
});

const exportQuerySchema = signalQuerySchema.extend({
  format: z.literal("csv")
});

const candleQuerySchema = z.object({
  exchange: z.enum(exchanges),
  symbol: symbolSchema,
  timeframe: z.enum(timeframes),
  limit: z.coerce.number().int().min(1).max(500).default(120)
});

const liquidationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  min_usd: z.coerce.number().min(0).max(1e15).default(0),
  symbol: symbolSchema.optional(),
  exchange: z.string().trim().max(64).regex(/^[A-Za-z0-9 _-]+$/).optional()
});

const pushEndpointSchema = z
  .string()
  .trim()
  .max(2_048)
  .url()
  .refine(isSafePushEndpoint, "Push endpoint must be a public HTTPS URL without credentials");

const pushKeySchema = z
  .string()
  .trim()
  .min(16)
  .max(512)
  .regex(/^[A-Za-z0-9_-]+={0,2}$/);

const pushSubscriptionSchema = z.object({
  endpoint: pushEndpointSchema,
  expirationTime: z.number().int().min(0).max(4_102_444_800_000).nullable().optional(),
  keys: z.object({
    p256dh: pushKeySchema,
    auth: pushKeySchema
  })
}).strict();

const pushUnsubscribeSchema = z.object({
  endpoint: pushEndpointSchema
}).strict();

type PushApi = {
  getPublicKey: () => string;
  subscribe: (subscription: WebPushSubscription) => void | Promise<void>;
  unsubscribe: (endpoint: string) => void | Promise<void>;
};

function httpError(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

function parseDate(value: string | undefined, field: "from" | "to"): number | undefined {
  if (value === undefined) return undefined;
  const timestamp = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  if (!Number.isSafeInteger(timestamp)) {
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
  onSettingsUpdate?: (settings: ReturnType<SettingsService["get"]>) => void,
  pushApi?: PushApi
): void {
  app.get("/api/health", async () => ({
    status: "ok",
    timestamp: Date.now(),
    uptime: Math.round(process.uptime())
  }));

  app.get("/api/markets", async (request) => {
    const query = marketQuerySchema.parse(request.query);
    return {
      data: marketData.listMarkets({
        exchange: query.exchange,
        min24hVolumeUsdt: query.min24hVolumeUsdt,
        minVolatilityPercent: query.minVolatilityPercent,
        search: query.search,
        limit: query.limit
      })
    };
  });

  const loadCandles = async (request: FastifyRequest) => {
    const query = candleQuerySchema.parse(request.query);
    const candles = await marketData.getCandles(
      query.exchange,
      query.symbol,
      query.timeframe,
      query.limit
    );
    return { data: candles };
  };

  app.get("/api/candles", loadCandles);
  app.get("/api/klines", loadCandles);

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
    const { id } = signalParamsSchema.parse(request.params);
    const signal = database.getSignal(id);
    if (!signal) throw httpError(404, "Signal not found");
    return { data: signal };
  });

  app.get("/api/stats", async (request) => ({
    data: database.getSignalStats(parseSignalFilters(request.query))
  }));

  app.get("/api/liquidations", async (request) => {
    const query = liquidationQuerySchema.parse(request.query);
    return {
      data: database.listLiquidations({
        limit: query.limit,
        minUsd: query.min_usd,
        symbol: query.symbol,
        exchange: query.exchange
      })
    };
  });

  const getPushPublicKey = () => {
    if (!pushApi) throw httpError(503, "Web Push is unavailable");
    return { data: { publicKey: pushApi.getPublicKey() } };
  };
  app.get("/api/push/vapid-public-key", getPushPublicKey);
  app.get("/api/push/public-key", getPushPublicKey);

  app.post("/api/push/subscribe", async (request) => {
    if (!pushApi) throw httpError(503, "Web Push is unavailable");
    const subscription = pushSubscriptionSchema.parse(request.body);
    await pushApi.subscribe(subscription);
    return { data: { enabled: true } };
  });

  app.post("/api/push/unsubscribe", async (request) => {
    if (!pushApi) throw httpError(503, "Web Push is unavailable");
    const { endpoint } = pushUnsubscribeSchema.parse(request.body);
    await pushApi.unsubscribe(endpoint);
    return { data: { enabled: false } };
  });

  app.get("/api/settings", async () => ({ data: settingsService.get() }));

  app.patch("/api/settings", async (request) => {
    const patch = settingsPatchSchema.parse(request.body);
    const settings = settingsService.update(patch);
    onSettingsUpdate?.(settings);
    return { data: settings };
  });
}
