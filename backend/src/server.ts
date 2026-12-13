import cors from "@fastify/cors";
import Fastify from "fastify";
import { z } from "zod";
import { registerApiRoutes } from "./api-routes/api-routes.js";
import { config } from "./config.js";
import { TerminalDatabase } from "./database/database.js";
import { ExchangeManager } from "./exchange-connectors/exchange-manager.js";
import { LiquidationTracker } from "./liquidation-tracker/liquidation-tracker.js";
import { MarketDataService } from "./market-data/market-data-service.js";
import { PushNotifier } from "./services/push-notifier.js";
import { SignalEngine } from "./signal-engine/signal-engine.js";
import { SettingsService } from "./settings-service.js";
import type { TerminalSettings, TradingSignal } from "./types.js";
import { createLogger } from "./utils.js";
import { registerSecurity } from "./security.js";
import { RealtimeServer } from "./websocket-server/websocket-server.js";

const logger = createLogger("server");
const app = Fastify({
  logger: false,
  trustProxy: true,
  bodyLimit: 64 * 1024
});

await app.register(cors, {
  origin: config.allowedOrigins,
  credentials: false,
  methods: ["GET", "POST", "PATCH", "OPTIONS"],
  allowedHeaders: ["Accept", "Content-Type"],
  exposedHeaders: ["Content-Disposition", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset"],
  maxAge: 86_400
});

registerSecurity(app, {
  allowedOrigins: config.allowedOrigins,
  isProduction: config.NODE_ENV === "production",
  rateLimits: config.security.rateLimits
});

const database = new TerminalDatabase(config.databasePath);
const defaultSettings: TerminalSettings = {
  mode: "scalp",
  enabledExchanges: config.enabledExchanges as TerminalSettings["enabledExchanges"],
  analysisTimeframes: config.analysisTimeframes as TerminalSettings["analysisTimeframes"],
  maxTrackedSymbols: config.MAX_TRACKED_SYMBOLS,
  min24hVolumeUsdt: config.MIN_24H_VOLUME_USDT,
  volumeSpikePercent: config.VOLUME_SPIKE_PERCENT,
  priceImpulsePercent: config.PRICE_IMPULSE_PERCENT,
  impulseCandles: config.IMPULSE_CANDLES,
  signalCooldownMinutes: config.SIGNAL_COOLDOWN_MINUTES,
  minLiquidationUsdt: config.MIN_LIQUIDATION_USDT,
  liquidationCascadeCount: config.LIQUIDATION_CASCADE_COUNT,
  liquidationCascadeWindowSeconds: config.LIQUIDATION_CASCADE_WINDOW_SECONDS
};
const settingsService = new SettingsService(defaultSettings, database);
const exchangeManager = new ExchangeManager(settingsService.get().enabledExchanges);
const pushNotifier = new PushNotifier(database, config.webPush);
const realtimeServer = new RealtimeServer(app.server, {
  allowedOrigins: config.allowedOrigins,
  maxConnectionsPerIp: config.security.websocket.maxConnectionsPerIp,
  messagesPerMinute: config.security.websocket.messagesPerMinute,
  trustProxy: true
});
let signalSink: (signal: TradingSignal) => void = () => undefined;
const signalEngine = new SignalEngine(settingsService.get(), (signal) => signalSink(signal));
const marketData = new MarketDataService(
  exchangeManager,
  database,
  signalEngine,
  settingsService,
  (event) => realtimeServer.broadcast(event)
);
signalSink = (signal) => {
  marketData.registerSignal(signal);
  void pushNotifier.notifySignal(signal);
};
const liquidationTracker = new LiquidationTracker(
  database,
  {
    cascadeCount: settingsService.get().liquidationCascadeCount,
    cascadeWindowSeconds: settingsService.get().liquidationCascadeWindowSeconds,
    streams: config.liquidations
  },
  (event) => {
    marketData.handleLiquidation(event);
    void pushNotifier.notifyLiquidation(event);
  },
  (event, count, notional) => marketData.handleLiquidationCascade(event, count, notional)
);

marketData.setAllowedSymbolHook((symbols) => liquidationTracker.setAllowedSymbols(symbols));
registerApiRoutes(
  app,
  database,
  marketData,
  settingsService,
  (settings) => {
    signalEngine.updateSettings(settings);
  },
  pushNotifier
);

app.setErrorHandler((error, _request, reply) => {
  const failure = error as { statusCode?: number; message?: string };
  const statusCode = failure.statusCode && failure.statusCode >= 400
    ? failure.statusCode
    : error instanceof z.ZodError
      ? 400
      : 500;
  logger.error("API request failed", failure.message ?? String(error));
  void reply.status(statusCode).send({
    error: statusCode >= 500 ? "Internal server error" : (failure.message ?? "Request failed")
  });
});

await app.listen({ host: config.HOST, port: config.PORT });
logger.info(`API listening on http://${config.HOST}:${config.PORT}`);
liquidationTracker.start();
void marketData.start(config.MARKET_POLL_MS);

const shutdown = async () => {
  logger.info("Shutting down");
  liquidationTracker.stop();
  await marketData.stop();
  realtimeServer.close();
  await exchangeManager.close();
  await app.close();
  database.close();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
