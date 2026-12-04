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
  Timeframe,
  TradingSignal
} from "../types.js";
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

export class MarketDataService {
  private snapshots: MarketSnapshot[] = [];
  private timer?: NodeJS.Timeout;
  private refreshing = false;
  private allowedSymbolHook?: (symbols: string[]) => void;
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
    for (const signal of this.database.getActiveSignals()) {
      if (signal.symbol !== symbol) continue;
      const isLong = signal.direction !== "dump";
      const hitStop = isLong ? price <= signal.stopLoss : price >= signal.stopLoss;
      const hitTp3 = isLong ? price >= signal.tp3 : price <= signal.tp3;
      const hitTp2 = isLong ? price >= signal.tp2 : price <= signal.tp2;
      const hitTp1 = isLong ? price >= signal.tp1 : price <= signal.tp1;
      if (hitStop) {
        this.database.updateSignalStatus(signal.id, "closed_sl");
        this.broadcast({ type: "signal:update", payload: { ...signal, status: "closed_sl" } });
      } else if (hitTp1) {
        const tpHit = hitTp3 ? 3 : hitTp2 ? 2 : 1;
        this.database.updateSignalStatus(signal.id, "closed_tp", tpHit);
        this.broadcast({
          type: "signal:update",
          payload: { ...signal, status: "closed_tp", tpHit }
        });
      }
    }
  }

  handleLiquidation(event: LiquidationEvent): void {
    this.broadcast({ type: "liquidation:new", payload: event });
  }

  handleLiquidationCascade(
    event: LiquidationEvent,
    cascadeCount: number,
    cascadeNotionalUsdt: number
  ): void {
    const exchange = ["binance", "kucoin", "gateio", "bingx"].includes(event.exchange)
      ? (event.exchange as ExchangeName)
      : "binance";
    const signal = this.signalEngine.createLiquidationCascadeSignal(
      exchange,
      event.symbol,
      "5m",
      event.price,
      event.side,
      cascadeCount,
      cascadeNotionalUsdt
    );
    this.broadcast({
      type: "liquidation:cascade",
      payload: { event, cascadeCount, cascadeNotionalUsdt, signalId: signal?.id }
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
                  candles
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
