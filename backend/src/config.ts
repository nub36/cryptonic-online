import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const booleanish = z
  .union([z.boolean(), z.string()])
  .transform((value) => value === true || String(value).toLowerCase() === "true");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().default(8081),
  DATABASE_PATH: z.string().default("./data/cryptonic.db"),
  ENABLED_EXCHANGES: z.string().default("binance,kucoin,gateio,bingx"),
  MARKET_POLL_MS: z.coerce.number().int().min(5_000).default(30_000),
  ANALYSIS_TIMEFRAMES: z.string().default("5m"),
  MAX_TRACKED_SYMBOLS: z.coerce.number().int().min(1).max(250).default(100),
  MIN_24H_VOLUME_USDT: z.coerce.number().min(0).default(10_000_000),
  VOLUME_SPIKE_PERCENT: z.coerce.number().min(100).default(180),
  PRICE_IMPULSE_PERCENT: z.coerce.number().min(0.1).default(1.8),
  IMPULSE_CANDLES: z.coerce.number().int().min(1).max(20).default(3),
  SIGNAL_COOLDOWN_MINUTES: z.coerce.number().int().min(45).default(45),
  MIN_LIQUIDATION_USDT: z.coerce.number().min(0).default(50_000),
  ENABLE_BINANCE_LIQUIDATIONS: booleanish.default(true),
  ENABLE_BYBIT_LIQUIDATIONS: booleanish.default(false),
  ENABLE_OKX_LIQUIDATIONS: booleanish.default(false),
  LIQUIDATION_CASCADE_COUNT: z.coerce.number().int().min(2).default(5),
  LIQUIDATION_CASCADE_WINDOW_SECONDS: z.coerce.number().int().min(5).default(60),
  VAPID_PUBLIC_KEY: z.string().trim().min(1).optional(),
  VAPID_PRIVATE_KEY: z.string().trim().min(1).optional(),
  VAPID_SUBJECT: z.string().trim().min(1).default("mailto:deploy@cryptonic.online"),
  PUSH_MIN_LIQ_USD: z.coerce.number().min(0).default(50_000),
  SITE_URL: z.string().trim().url().default("https://cryptonic.online")
});

const env = envSchema.parse(process.env);
const split = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const config = {
  ...env,
  databasePath:
    env.NODE_ENV === "test"
      ? ":memory:"
      : path.resolve(backendRoot, env.DATABASE_PATH),
  enabledExchanges: split(env.ENABLED_EXCHANGES),
  analysisTimeframes: split(env.ANALYSIS_TIMEFRAMES),
  liquidations: {
    binance: env.ENABLE_BINANCE_LIQUIDATIONS,
    bybit: env.ENABLE_BYBIT_LIQUIDATIONS,
    okx: env.ENABLE_OKX_LIQUIDATIONS
  },
  webPush: {
    vapidPublicKey: env.VAPID_PUBLIC_KEY,
    vapidPrivateKey: env.VAPID_PRIVATE_KEY,
    vapidSubject: env.VAPID_SUBJECT,
    minLiquidationUsd: env.PUSH_MIN_LIQ_USD,
    siteUrl: env.SITE_URL
  }
} as const;
