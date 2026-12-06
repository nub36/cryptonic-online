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
import { calculateAtr, calculateEma } from "../signal-engine/indicators.js";
import type { MinMaxAnalysisInput } from "../signal-engine/min-max-liquidity-ob.js";
import { PumpDumpClassifier } from "./pump-dump-classifier.js";
import { buildSymbolCandidates, normalizeCandles } from "./symbol-resolver.js";
import { createLogger, sleep } from "../utils.js";

export type BroadcastEvent = {
  type:
    | "signal:new"
    | "signal:update"
    | "liquidation:new"
    | "liquidation:cascade"
    | "market:snapshot"
    | "market:event";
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
  private readonly pumpDumpClassifier = new PumpDumpClassifier();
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
    const exchanges: ExchangeName[] = [
      exchange,
      ...(["kucoin", "gateio", "binance", "bingx"] as ExchangeName[])
    ].filter((candidate, index, values) => values.indexOf(candidate) === index);
    const candidates = buildSymbolCandidates(symbol);

    for (const candidateExchange of exchanges) {
      for (const candidateSymbol of candidates) {
        try {
          const candles = await this.exchangeManager.getCandles(
            candidateExchange,
            candidateSymbol,
            timeframe,
            Math.min(limit, 500)
          );
          const normalized = normalizeCandles(candles);
          if (normalized.length > 0) return normalized;
        } catch (error) {
          if (
            candidateExchange === exchanges.at(-1) &&
            candidateSymbol === candidates.at(-1)
          ) {
            this.logger.warn(
              `Candle lookup failed for ${candidateExchange}:${candidateSymbol}`,
              String(error)
            );
          }
        }
      }
    }
    return [];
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
      const riskDistance = Math.abs(signal.entryPrice - signal.stopLoss);
      const rMultiple = riskDistance > 0 ? favorableMove / riskDistance : 0;
      const metadataBreakevenStop = signal.metadata.breakevenStop;
      const breakevenStop = typeof metadataBreakevenStop === "number"
        ? metadataBreakevenStop
        : signal.entryPrice + (isLong ? 1 : -1) * Math.max(signal.atr * 0.05, signal.entryPrice * 0.0001);
      const shouldProtectBreakeven =
        signal.strategy === "min_max_liquidity_ob" &&
        (hitTp1 || rMultiple >= 1) &&
        signal.status !== "breakeven_protected";

      let status = signal.status;
      let tpHit = signal.tpHit;
      let stopLoss = signal.stopLoss;
      if (signal.status === "active" && signal.expiresAt > 0 && now > signal.expiresAt) {
        status = "expired";
      } else if (
        (signal.status === "active" || signal.status === "breakeven_protected") &&
        hitStop
      ) {
        status = "sl_hit";
      } else if (shouldProtectBreakeven) {
        status = "breakeven_protected";
        stopLoss = breakevenStop;
        if (hitTp1) tpHit = 1;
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
        stopLoss !== signal.stopLoss ||
        maePercent !== signal.maePercent ||
        mfePercent !== signal.mfePercent ||
        durationMinutes !== signal.durationMinutes;
      if (!changed) continue;

      this.database.updateSignalLifecycle(signal.id, {
        status,
        tpHit,
        stopLoss,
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
            stopLoss,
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
      records.filter((record) => record.createdAt >= Date.now() - 180_000)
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
                let minMaxAnalysis: MinMaxAnalysisInput | undefined;
                if (timeframe === "5m") {
                  const rangeCandles = await this.exchangeManager.getCandles(
                    snapshot.exchange,
                    snapshot.symbol,
                    "15m",
                    60
                  );
                  if (rangeCandles.length >= 20) {
                    minMaxAnalysis = { rangeCandles, executionCandles: candles };
                  }
                } else if (timeframe === "15m") {
                  const executionCandles = await this.exchangeManager.getCandles(
                    snapshot.exchange,
                    snapshot.symbol,
                    "5m",
                    60
                  );
                  if (executionCandles.length >= 4) {
                    minMaxAnalysis = { rangeCandles: candles, executionCandles };
                  }
                }
                this.signalEngine.processCandles(
                  snapshot.exchange,
                  snapshot.symbol,
                  timeframe,
                  candles,
                  {
                    ...context,
                    liquidationVolume60s: this.getLiquidationVolumes(snapshot.symbol),
                    consecutiveStops: this.getConsecutiveStops(snapshot.symbol)
                  },
                  minMaxAnalysis
                );
                this.classifyMarketEvent(snapshot, candles, timeframe, context);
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

  private getLiquidationVolumes(
    symbol: string,
    windowMs = 60_000
  ): { long: number; short: number } {
    const cutoff = Date.now() - windowMs;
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

  private getConsecutiveStops(symbol: string): number {
    let count = 0;
    for (const signal of this.database.listSignals({ symbol, limit: 20 })) {
      if (signal.status === "sl_hit" || signal.status === "closed_sl") count += 1;
      else break;
    }
    return count;
  }

  private classifyMarketEvent(
    snapshot: MarketSnapshot,
    candles: Candle[],
    timeframe: Timeframe,
    context: SignalContext
  ): void {
    if (candles.length < 2) return;
    const timeframeSeconds: Record<Timeframe, number> = {
      "1m": 60,
      "5m": 300,
      "15m": 900,
      "1h": 3_600,
      "4h": 14_400,
      "1d": 86_400
    };
    const seconds = timeframeSeconds[timeframe];
    const windowCount = Math.min(
      candles.length,
      seconds <= 180 ? Math.max(1, Math.round(180 / seconds)) : 1
    );
    const windowCandles = candles.slice(-windowCount);
    const priorCandles = candles.slice(0, -windowCount);
    const first = windowCandles[0]!;
    const last = windowCandles.at(-1)!;
    const quoteVolume = (candle: Candle): number =>
      candle.quoteVolume ?? candle.volume * candle.close;
    const quoteVolumeWindowUsdt = windowCandles.reduce(
      (sum, candle) => sum + quoteVolume(candle),
      0
    );
    const baselineCandles = priorCandles.slice(-30);
    const quoteVolumeBaselineUsdt = baselineCandles.length > 0
      ? baselineCandles.reduce((sum, candle) => sum + quoteVolume(candle), 0) / baselineCandles.length
      : 0;
    const takerBuyQuoteVolume = windowCandles.reduce(
      (sum, candle) => sum + (candle.takerBuyQuoteVolume ?? 0),
      0
    );
    const high = Math.max(...windowCandles.map((candle) => candle.high));
    const low = Math.min(...windowCandles.map((candle) => candle.low));
    const fallbackBuyRatio = high > low ? (last.close - low) / (high - low) : 0.5;
    const priorLookback = Math.max(1, Math.round(3_600 / seconds));
    const priorIndex = Math.max(0, candles.length - 1 - windowCount - priorLookback);
    const priorPrice = candles[priorIndex]?.close ?? first.open;
    const preReturn1h = priorPrice > 0 ? (first.open - priorPrice) / priorPrice : 0;
    const priorWindow = candles.slice(
      Math.max(0, candles.length - windowCount - 20),
      Math.max(0, candles.length - windowCount)
    );
    const rangeBreakout = priorWindow.length > 0 && (
      last.close > Math.max(...priorWindow.map((candle) => candle.high)) ||
      last.close < Math.min(...priorWindow.map((candle) => candle.low))
    );
    const liquidationVolumes = this.getLiquidationVolumes(snapshot.symbol, 180_000);
    const result = this.pumpDumpClassifier.evaluate({
      exchange: snapshot.exchange,
      symbol: snapshot.symbol,
      priceStart: first.open,
      priceNow: last.close,
      priceHighWindow: high,
      priceLowWindow: low,
      atr14: calculateAtr(candles, 14),
      quoteVolumeWindowUsdt,
      quoteVolumeBaselineUsdt,
      buyRatio: takerBuyQuoteVolume > 0
        ? takerBuyQuoteVolume / Math.max(quoteVolumeWindowUsdt, Number.EPSILON)
        : fallbackBuyRatio,
      preReturn1h,
      liquidationLong180sUsdt: liquidationVolumes.long,
      liquidationShort180sUsdt: liquidationVolumes.short,
      btcRelativeStrength: last.close >= first.open
        ? context.btcTrend === "bullish"
        : context.btcTrend === "bearish",
      rangeBreakout
    });
    if (result.event) {
      this.broadcast({ type: "market:event", payload: result.event });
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
