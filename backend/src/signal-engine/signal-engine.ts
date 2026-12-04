import { randomUUID } from "node:crypto";
import type {
  Candle,
  ExchangeName,
  SignalDirection,
  TerminalSettings,
  Timeframe,
  TradingSignal
} from "../types.js";
import { round } from "../utils.js";
import { calculateAtr, calculatePriceChangePercent, calculateVolumeRatio } from "./indicators.js";

export interface SignalCandidate {
  exchange: ExchangeName;
  symbol: string;
  timeframe: Timeframe;
  direction: SignalDirection;
  type: TradingSignal["type"];
  confidence: number;
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  atr: number;
  volumeRatio: number;
  priceChangePercent: number;
  metadata: Record<string, unknown>;
}

export class SignalEngine {
  private readonly cooldowns = new Map<string, number>();

  constructor(
    private settings: TerminalSettings,
    private readonly onSignal: (signal: TradingSignal) => void | Promise<void>
  ) {}

  updateSettings(settings: TerminalSettings): void {
    this.settings = settings;
  }

  processCandles(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[]
  ): TradingSignal | undefined {
    const candidate = this.findCandidate(exchange, symbol, timeframe, candles);
    if (!candidate) return undefined;
    const key = `${exchange}:${symbol}:${candidate.direction}`;
    const cooldownUntil = this.cooldowns.get(key) ?? 0;
    if (Date.now() < cooldownUntil) return undefined;

    const now = Date.now();
    const signal: TradingSignal = {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      ...candidate,
      status: "active",
      tpHit: 0
    };
    this.cooldowns.set(key, now + this.settings.signalCooldownMinutes * 60_000);
    void this.onSignal(signal);
    return signal;
  }

  createLiquidationCascadeSignal(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    price: number,
    liquidatedSide: "long" | "short",
    cascadeCount: number,
    cascadeNotionalUsdt: number
  ): TradingSignal | undefined {
    const direction: SignalDirection = liquidatedSide === "long" ? "liquidation_rebound" : "dump";
    const risk = Math.max(price * 0.006, price * 0.01);
    const signal: TradingSignal = {
      id: randomUUID(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      exchange,
      symbol,
      timeframe,
      direction,
      type: "liquidation_cascade",
      confidence: Math.min(96, 62 + cascadeCount * 4),
      entryPrice: round(price, 8),
      stopLoss: round(direction === "dump" ? price + risk : price - risk, 8),
      tp1: round(direction === "dump" ? price - risk * 2 : price + risk * 2, 8),
      tp2: round(direction === "dump" ? price - risk * 3 : price + risk * 3, 8),
      tp3: round(direction === "dump" ? price - risk * 5 : price + risk * 5, 8),
      atr: round(risk, 8),
      volumeRatio: cascadeCount,
      priceChangePercent: 0,
      status: "active",
      tpHit: 0,
      metadata: { cascadeCount, cascadeNotionalUsdt }
    };
    void this.onSignal(signal);
    return signal;
  }

  private findCandidate(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[]
  ): SignalCandidate | undefined {
    if (candles.length < Math.max(35, this.settings.impulseCandles + 1)) return undefined;
    const timeframeMinutes = this.timeframeMinutes(timeframe);
    const recentCandles = Math.min(5, Math.max(1, Math.floor(5 / timeframeMinutes)));
    const volumeRatio = calculateVolumeRatio(candles, recentCandles);
    const priceChangePercent = calculatePriceChangePercent(candles, this.settings.impulseCandles);
    const volumeThreshold = 1 + this.settings.volumeSpikePercent / 100;
    const hasVolumeSpike = volumeRatio >= volumeThreshold;
    const hasPriceImpulse = Math.abs(priceChangePercent) >= this.settings.priceImpulsePercent;
    if (!hasVolumeSpike || !hasPriceImpulse) return undefined;

    const direction: SignalDirection = priceChangePercent > 0 ? "pump" : "dump";
    const entryPrice = candles.at(-1)!.close;
    const atr = calculateAtr(candles, 14);
    const minimumRisk = entryPrice * 0.006;
    const riskDistance = Math.max(atr * 1.25, minimumRisk);
    const sign = direction === "pump" ? 1 : -1;
    const confidence = Math.min(
      98,
      Math.round(
        45 +
          Math.min(25, Math.abs(priceChangePercent) * 5) +
          Math.min(20, (volumeRatio - volumeThreshold) * 8) +
          Math.min(8, atr / entryPrice * 100 * 4)
      )
    );

    return {
      exchange,
      symbol,
      timeframe,
      direction,
      type: "volume_price",
      confidence,
      entryPrice: round(entryPrice, 8),
      stopLoss: round(entryPrice - sign * riskDistance, 8),
      tp1: round(entryPrice + sign * riskDistance * 2, 8),
      tp2: round(entryPrice + sign * riskDistance * 3, 8),
      tp3: round(entryPrice + sign * riskDistance * 5, 8),
      atr: round(atr, 8),
      volumeRatio: round(volumeRatio, 3),
      priceChangePercent: round(priceChangePercent, 4),
      metadata: { riskReward: { tp1: 2, tp2: 3, tp3: 5 }, recentCandles }
    };
  }

  private timeframeMinutes(timeframe: Timeframe): number {
    const values: Record<Timeframe, number> = {
      "1m": 1,
      "5m": 5,
      "15m": 15,
      "1h": 60,
      "4h": 240,
      "1d": 1440
    };
    return values[timeframe];
  }
}
