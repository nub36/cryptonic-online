import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const booleanish = z
  .union([z.boolean(), z.string()])
  .transform((value) => value === true || String(value).toLowerCase() === "true");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().trim().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().max(65_535).default(8081),
  DATABASE_PATH: z.string().trim().min(1).default("./data/cryptonic.db"),
  ENABLED_EXCHANGES: z.string().trim().min(1).default("binance,kucoin,gateio,bingx"),
  MARKET_POLL_MS: z.coerce.number().int().min(5_000).default(30_000),
  ANALYSIS_TIMEFRAMES: z.string().trim().min(1).default("5m"),
  MAX_TRACKED_SYMBOLS: z.coerce.number().int().min(1).max(250).default(100),
  MIN_24H_VOLUME_USDT: z.coerce.number().min(0).max(1e15).default(10_000_000),
  VOLUME_SPIKE_PERCENT: z.coerce.number().min(100).max(10_000).default(180),
  PRICE_IMPULSE_PERCENT: z.coerce.number().min(0.1).max(100).default(1.8),
  IMPULSE_CANDLES: z.coerce.number().int().min(1).max(20).default(3),
  SIGNAL_COOLDOWN_MINUTES: z.coerce.number().int().min(45).max(10_080).default(45),
  MIN_LIQUIDATION_USDT: z.coerce.number().min(0).max(1e12).default(0),
  ENABLE_BINANCE_LIQUIDATIONS: booleanish.default(true),
  ENABLE_BYBIT_LIQUIDATIONS: booleanish.default(false),
  ENABLE_OKX_LIQUIDATIONS: booleanish.default(false),
  LIQUIDATION_CASCADE_COUNT: z.coerce.number().int().min(2).max(100).default(5),
  LIQUIDATION_CASCADE_WINDOW_SECONDS: z.coerce.number().int().min(5).max(86_400).default(60),
  VAPID_PUBLIC_KEY: z.string().trim().min(1).max(512).optional(),
  VAPID_PRIVATE_KEY: z.string().trim().min(1).max(512).optional(),
  VAPID_SUBJECT: z.string().trim().min(1).max(256).default("mailto:deploy@cryptonic.online"),
  SITE_URL: z.string().trim().url().max(512).default("https://cryptonic.online"),
  ALLOWED_ORIGINS: z.string().trim().default(""),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).max(3_600_000).default(60_000),
  RATE_LIMIT_GENERAL_MAX: z.coerce.number().int().min(1).max(100_000).default(300),
  RATE_LIMIT_MUTATION_MAX: z.coerce.number().int().min(1).max(10_000).default(30),
  RATE_LIMIT_EXPORT_MAX: z.coerce.number().int().min(1).max(1_000).default(10),
  RATE_LIMIT_CANDLE_MAX: z.coerce.number().int().min(1).max(10_000).default(120),
  WEBSOCKET_MAX_CONNECTIONS_PER_IP: z.coerce.number().int().min(1).max(1_000).default(20),
  WEBSOCKET_MESSAGES_PER_MINUTE: z.coerce.number().int().min(1).max(10_000).default(120)
});

const env = envSchema.parse(process.env);
const split = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
const normalizeOrigin = (value: string): string | undefined => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
};

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const configuredOrigins = split(env.ALLOWED_ORIGINS);
const defaultOrigins =
  env.NODE_ENV === "production"
    ? [env.SITE_URL]
    : [env.SITE_URL, "http://localhost:5173", "http://127.0.0.1:5173"];
const allowedOrigins = [
  ...new Set((configuredOrigins.length > 0 ? configuredOrigins : defaultOrigins).map(normalizeOrigin).filter(Boolean))
] as string[];

export const config = {
  ...env,
  databasePath:
    env.NODE_ENV === "test"
      ? ":memory:"
      : path.resolve(backendRoot, env.DATABASE_PATH),
  enabledExchanges: split(env.ENABLED_EXCHANGES),
  analysisTimeframes: split(env.ANALYSIS_TIMEFRAMES),
  allowedOrigins,
  liquidations: {
    binance: env.ENABLE_BINANCE_LIQUIDATIONS,
    bybit: env.ENABLE_BYBIT_LIQUIDATIONS,
    okx: env.ENABLE_OKX_LIQUIDATIONS
  },
  security: {
    rateLimits: {
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      generalMax: env.RATE_LIMIT_GENERAL_MAX,
      mutationMax: env.RATE_LIMIT_MUTATION_MAX,
      exportMax: env.RATE_LIMIT_EXPORT_MAX,
      candleMax: env.RATE_LIMIT_CANDLE_MAX
    },
    websocket: {
      maxConnectionsPerIp: env.WEBSOCKET_MAX_CONNECTIONS_PER_IP,
      messagesPerMinute: env.WEBSOCKET_MESSAGES_PER_MINUTE
    }
  },
  webPush: {
    vapidPublicKey: env.VAPID_PUBLIC_KEY,
    vapidPrivateKey: env.VAPID_PRIVATE_KEY,
    vapidSubject: env.VAPID_SUBJECT,
    siteUrl: env.SITE_URL
  }
} as const;
