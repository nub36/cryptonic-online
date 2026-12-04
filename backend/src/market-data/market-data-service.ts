import type { TerminalDatabase } from "../database/database.js";
import type { ExchangeManager } from "../exchange-connectors/exchange-manager.js";
import type { SignalEngine } from "../signal-engine/signal-engine.js";
import type { SettingsService } from "../settings-service.js";
import type {
  Candle,
  ExchangeName,
  LiquidationEvent,
  MarketFilters,
  MarketSnapshot,
  SignalContext,
  Timeframe,
  TradingSignal
} from "../types.js";
import { calculateEma } from "../signal-engine/indicators.js";
import { createLogger, sleep } from "../utils.js";

export type BroadcastEvent = {
  type:
    | "signal:new"
    | "signal:update"
    | "liquidation:new"
    | "liquidation:cascade"
    | "market:snapshot";
  payload: unknown;
};

type LiquidationMemoryRecord = {
  createdAt: number;
  side: "long" | "short";
  notionalUsdt: number;
};

export class MarketDataService {
  private snapshots: MarketSnapshot[] = [];
  private timer?: NodeJS.Timeout;
  private refreshing = false;
  private allowedSymbolHook?: (symbols: string[]) => void;
  private readonly recentLiquidations = new Map<string, LiquidationMemoryRecord[]>();
  private readonly logger = createLogger("market-data");

  constructor(
    private readonly exchangeManager: ExchangeManager,
    private readonly database: TerminalDatabase,
    private readonly signalEngine: SignalEngine,
    private readonly settings: SettingsService,
    private readonly broadcast: (event: BroadcastEvent) => void
  ) {}

  async start(marketPollMs: number): Promise<void> {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), marketPollMs);
    this.timer.unref();
  }

  async refresh(): Promise<void> {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const settings = this.settings.get();
      const snapshots = await this.exchangeManager.refreshMarkets(
        settings.min24hVolumeUsdt,
        settings.maxTrackedSymbols
      );
      this.snapshots = snapshots;
      this.setAllowedLiquidationSymbols();
      this.broadcast({
        type: "market:snapshot",
        payload: snapshots.slice(0, 100)
      });
      await this.analyzeMarkets(snapshots, settings.analysisTimeframes);
    } catch (error) {
      this.logger.error("Market refresh failed", String(error));
    } finally {
      this.refreshing = false;
    }
  }

  listMarkets(filters: MarketFilters): MarketSnapshot[] {
    return this.exchangeManager.filterMarkets(this.snapshots, filters);
  }

  async getCandles(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    limit = 120
  ): Promise<Candle[]> {
    return this.exchangeManager.getCandles(exchange, symbol, timeframe, Math.min(limit, 500));
  }

  updateSignalStatuses(price: number, symbol: string): void {
    const now = Date.now();
    for (const signal of this.database.getActiveSignals()) {
      if (signal.symbol !== symbol) continue;
      const isLong = signal.direction !== "dump";
      const favorableMove = isLong ? price - signal.entryPrice : signal.entryPrice - price;
      const adverseMove = isLong ? signal.entryPrice - price : price - signal.entryPrice;
      const mfePercent = Math.max(signal.mfePercent, (favorableMove / signal.entryPrice) * 100);
      const maePercent = Math.max(signal.maePercent, (adverseMove / signal.entryPrice) * 100);
      const durationMinutes = (now - signal.createdAt) / 60_000;
      const hitStop = isLong ? price <= signal.stopLoss : price >= signal.stopLoss;
      const hitTp3 = isLong ? price >= signal.tp3 : price <= signal.tp3;
      const hitTp2 = isLong ? price >= signal.tp2 : price <= signal.tp2;
      const hitTp1 = isLong ? price >= signal.tp1 : price <= signal.tp1;

      let status = signal.status;
      let tpHit = signal.tpHit;
      if (signal.status === "active" && signal.expiresAt > 0 && now > signal.expiresAt) {
        status = "expired";
      } else if (signal.status === "active" && hitStop) {
        status = "sl_hit";
      } else if (hitTp2) {
        status = "tp2_hit";
        tpHit = hitTp3 ? 3 : 2;
      } else if (signal.status === "active" && hitTp1) {
        status = "tp1_hit";
        tpHit = 1;
      }

      const changed =
        status !== signal.status ||
        tpHit !== signal.tpHit ||
        maePercent !== signal.maePercent ||
        mfePercent !== signal.mfePercent ||
        durationMinutes !== signal.durationMinutes;
      if (!changed) continue;

      this.database.updateSignalLifecycle(signal.id, {
        status,
        tpHit,
        maePercent,
        mfePercent,
        durationMinutes
      });
      if (status !== signal.status) {
        this.broadcast({
          type: "signal:update",
          payload: {
            ...signal,
            status,
            tpHit,
            maePercent,
            mfePercent,
            durationMinutes
          }
        });
      }
    }
  }

  handleLiquidation(event: LiquidationEvent): void {
    const records = this.recentLiquidations.get(event.symbol) ?? [];
    records.push({
      createdAt: event.createdAt,
      side: event.side,
      notionalUsdt: event.notionalUsdt
    });
    this.recentLiquidations.set(
      event.symbol,
      records.filter((record) => record.createdAt >= Date.now() - 120_000)
    );
    this.broadcast({ type: "liquidation:new", payload: event });
  }

  handleLiquidationCascade(
    event: LiquidationEvent,
    cascadeCount: number,
    cascadeNotionalUsdt: number
  ): void {
    void this.evaluateLiquidationReversal(event, cascadeCount, cascadeNotionalUsdt);
  }

  private async evaluateLiquidationReversal(
    event: LiquidationEvent,
    cascadeCount: number,
    cascadeNotionalUsdt: number
  ): Promise<void> {
    const exchange = ["binance", "kucoin", "gateio", "bingx"].includes(event.exchange)
      ? (event.exchange as ExchangeName)
      : "binance";
    let signalId: string | undefined;
    try {
      const candles = await this.exchangeManager.getCandles(exchange, event.symbol, "5m", 120);
      const liquidationVolume60s = this.getLiquidationVolumes(event.symbol);
      if (event.side === "long") {
        liquidationVolume60s.long = Math.max(liquidationVolume60s.long, cascadeNotionalUsdt);
      } else {
        liquidationVolume60s.short = Math.max(liquidationVolume60s.short, cascadeNotionalUsdt);
      }
      signalId = this.signalEngine.createLiquidationReversalSignal(
        exchange,
        event.symbol,
        "5m",
        candles,
        {
          btcTrend: "neutral",
          btcChangePercent: 0,
          liquidationVolume60s
        }
      )?.id;
    } catch (error) {
      this.logger.warn(`Liquidation reversal analysis failed for ${event.symbol}`, String(error));
    }
    this.broadcast({
      type: "liquidation:cascade",
      payload: { event, cascadeCount, cascadeNotionalUsdt, signalId }
    });
  }

  registerSignal(signal: TradingSignal): void {
    this.database.insertSignal(signal);
    this.broadcast({ type: "signal:new", payload: signal });
  }

  setAllowedLiquidationSymbols(): void {
    const preferred = this.getPreferredSymbols(
      this.snapshots,
      this.settings.get().maxTrackedSymbols
    );
    this.allowedSymbolHook?.(preferred.map((snapshot) => snapshot.symbol));
  }

  setAllowedSymbolHook(hook: (symbols: string[]) => void): void {
    this.allowedSymbolHook = hook;
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
  }

  private async analyzeMarkets(snapshots: MarketSnapshot[], timeframes: Timeframe[]): Promise<void> {
    const preferred = this.getPreferredSymbols(snapshots, this.settings.get().maxTrackedSymbols);
    for (const timeframe of timeframes) {
      const context = await this.getBtcContext(snapshots, timeframe);
      for (let index = 0; index < preferred.length; index += 5) {
        const batch = preferred.slice(index, index + 5);
        await Promise.all(
          batch.map(async (snapshot) => {
            try {
              const candles = await this.exchangeManager.getCandles(
                snapshot.exchange,
                snapshot.symbol,
                timeframe,
                120
              );
              if (candles.length > 0) {
                this.updateSignalStatuses(candles.at(-1)!.close, snapshot.symbol);
                this.signalEngine.processCandles(
                  snapshot.exchange,
                  snapshot.symbol,
                  timeframe,
                  candles,
                  {
                    ...context,
                    liquidationVolume60s: this.getLiquidationVolumes(snapshot.symbol)
                  }
                );
              }
            } catch (error) {
              this.logger.warn(`Candle analysis failed for ${snapshot.symbol}`, String(error));
            }
          })
        );
        await sleep(25);
      }
    }
  }

  private async getBtcContext(snapshots: MarketSnapshot[], timeframe: Timeframe): Promise<SignalContext> {
    const empty: SignalContext = {
      btcTrend: "neutral",
      btcChangePercent: 0,
      liquidationVolume60s: { long: 0, short: 0 }
    };
    if (timeframe !== "15m" && timeframe !== "1h") return empty;
    const btc = snapshots.find((snapshot) => snapshot.base === "BTC");
    if (!btc) return empty;
    try {
      const candles = await this.exchangeManager.getCandles(btc.exchange, btc.symbol, "15m", 60);
      if (candles.length < 21) return empty;
      const ema20 = calculateEma(candles.map((candle) => candle.close), 20);
      const last = candles.at(-1)!;
      const previous = candles.at(-2)!;
      return {
        btcTrend: last.close >= ema20 ? "bullish" : "bearish",
        btcChangePercent: previous.close > 0 ? ((last.close - previous.close) / previous.close) * 100 : 0,
        liquidationVolume60s: { long: 0, short: 0 }
      };
    } catch (error) {
      this.logger.warn("BTC context failed", String(error));
      return empty;
    }
  }

  private getLiquidationVolumes(symbol: string): { long: number; short: number } {
    const cutoff = Date.now() - 60_000;
    const records = (this.recentLiquidations.get(symbol) ?? []).filter(
      (record) => record.createdAt >= cutoff
    );
    return {
      long: records
        .filter((record) => record.side === "long")
        .reduce((sum, record) => sum + record.notionalUsdt, 0),
      short: records
        .filter((record) => record.side === "short")
        .reduce((sum, record) => sum + record.notionalUsdt, 0)
    };
  }

  private getPreferredSymbols(snapshots: MarketSnapshot[], limit: number): MarketSnapshot[] {
    const bestByBase = new Map<string, MarketSnapshot>();
    for (const snapshot of snapshots) {
      const current = bestByBase.get(snapshot.base);
      if (!current || snapshot.quoteVolume24h > current.quoteVolume24h) {
        bestByBase.set(snapshot.base, snapshot);
      }
    }
    return [...bestByBase.values()]
      .sort((left, right) => right.quoteVolume24h - left.quoteVolume24h)
      .slice(0, limit);
  }
}
