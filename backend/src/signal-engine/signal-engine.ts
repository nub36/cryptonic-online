import { randomUUID } from "node:crypto";
import type {
  BtcTrend,
  Candle,
  ExchangeName,
  SignalContext,
  SignalDirection,
  SignalPriority,
  TerminalSettings,
  Timeframe,
  TradingMode,
  TradingSignal
} from "../types.js";
import { round } from "../utils.js";
import {
  calculateAtr,
  calculateCandleBodyRatio,
  calculateCurrentVolumeRatio,
  calculatePriceChangePercent,
  hasNoCounterShadow
} from "./indicators.js";

export interface SignalCandidate {
  exchange: ExchangeName;
  symbol: string;
  timeframe: Timeframe;
  mode: TradingMode;
  direction: SignalDirection;
  type: TradingSignal["type"];
  detectorType: TradingSignal["detectorType"];
  priority: SignalPriority;
  confidence: number;
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  atr: number;
  rvol: number;
  volumeRatio: number;
  candleBodyRatio: number;
  btcTrend: BtcTrend;
  liquidationVolume60s: number;
  maePercent: number;
  mfePercent: number;
  durationMinutes: number;
  expiresAt: number;
  priceChangePercent: number;
  metadata: Record<string, unknown>;
}

const isSupportedTimeframe = (values: readonly Timeframe[], timeframe: Timeframe): boolean =>
  values.includes(timeframe);

const modeRules = {
  scalp: {
    timeframes: ["1m", "5m"],
    rvol: 2.5,
    bodyRatio: 60,
    atrMultiplier: 1.2,
    tp1: 1.5,
    tp2: 2.5,
    tp3: 4,
    holdMinutes: 30
  },
  swing: {
    timeframes: ["15m", "1h"],
    rvol: 3.5,
    bodyRatio: 70,
    atrMultiplier: 1.8,
    tp1: 2,
    tp2: 4,
    tp3: 6,
    holdMinutes: 48 * 60
  }
} as const;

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
    candles: Candle[],
    context?: SignalContext
  ): TradingSignal | undefined {
    const candidate = this.findCandidate(exchange, symbol, timeframe, candles, context);
    if (!candidate || !this.claimCooldown(symbol)) return undefined;

    const now = Date.now();
    const signal: TradingSignal = {
      id: randomUUID(),
      createdAt: now,
      updatedAt: now,
      ...candidate,
      expiresAt: now + modeRules[candidate.mode].holdMinutes * 60_000,
      status: "active",
      tpHit: 0
    };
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
    if (!this.claimCooldown(symbol)) return undefined;
    const mode = this.settings.mode;
    const rules = modeRules[mode];
    const normalizedTimeframe = isSupportedTimeframe(rules.timeframes, timeframe) ? timeframe : rules.timeframes[0];
    const direction: SignalDirection = liquidatedSide === "long" ? "liquidation_rebound" : "dump";
    const type: TradingSignal["type"] = liquidatedSide === "short" ? "dump" : "pump";
    const isShort = type === "dump";
    const risk = Math.max(price * 0.006, price * (mode === "scalp" ? 0.006 : 0.01));
    const priority: SignalPriority =
      cascadeNotionalUsdt >= 100_000
        ? "critical"
        : cascadeNotionalUsdt >= 30_000
          ? "high"
          : "normal";
    const signal: TradingSignal = {
      id: randomUUID(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      exchange,
      symbol,
      timeframe: normalizedTimeframe,
      mode,
      direction,
      type,
      detectorType: "liquidation_cascade",
      priority,
      confidence: Math.min(98, 62 + cascadeCount * 4 + (priority === "normal" ? 0 : 8)),
      entryPrice: round(price, 8),
      stopLoss: round(isShort ? price + risk : price - risk, 8),
      tp1: round(isShort ? price - risk * rules.tp1 : price + risk * rules.tp1, 8),
      tp2: round(isShort ? price - risk * rules.tp2 : price + risk * rules.tp2, 8),
      tp3: round(isShort ? price - risk * rules.tp3 : price + risk * rules.tp3, 8),
      atr: round(risk / rules.atrMultiplier, 8),
      rvol: cascadeCount,
      volumeRatio: cascadeCount,
      candleBodyRatio: 100,
      btcTrend: "neutral",
      liquidationVolume60s: cascadeNotionalUsdt,
      maePercent: 0,
      mfePercent: 0,
      durationMinutes: 0,
      expiresAt: Date.now() + rules.holdMinutes * 60_000,
      priceChangePercent: 0,
      status: "active",
      tpHit: 0,
      metadata: {
        cascadeCount,
        cascadeNotionalUsdt,
        riskReward: { tp1: rules.tp1, tp2: rules.tp2, tp3: rules.tp3 }
      }
    };
    void this.onSignal(signal);
    return signal;
  }

  private findCandidate(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[],
    context?: SignalContext
  ): SignalCandidate | undefined {
    const mode = this.settings.mode;
    const rules = modeRules[mode];
    if (!isSupportedTimeframe(rules.timeframes, timeframe) || candles.length < 35) return undefined;

    const signalCandle = candles.at(-1)!;
    const rvol = calculateCurrentVolumeRatio(candles, 30);
    const candleBodyRatio = calculateCandleBodyRatio(signalCandle);
    const priceChangePercent = calculatePriceChangePercent(candles, this.settings.impulseCandles);
    const type: TradingSignal["type"] = priceChangePercent >= 0 ? "pump" : "dump";
    const direction: SignalDirection = type === "dump" ? "dump" : "pump";
    const hasPriceImpulse = Math.abs(priceChangePercent) >= this.settings.priceImpulsePercent;
    if (rvol < rules.rvol || candleBodyRatio < rules.bodyRatio || !hasPriceImpulse) return undefined;
    if (mode === "swing" && !hasNoCounterShadow(signalCandle, type)) return undefined;

    const base = symbol.split("/")[0] ?? symbol;
    const btcTrend = context?.btcTrend ?? "neutral";
    const btcChangePercent = context?.btcChangePercent ?? 0;
    if (mode === "swing" && base !== "BTC") {
      const btcSupportsLong = btcTrend === "bullish" && btcChangePercent >= -0.3;
      const btcSupportsShort = btcTrend === "bearish" && btcChangePercent <= 0.3;
      if (type === "pump" ? !btcSupportsLong : !btcSupportsShort) return undefined;
    }

    const entryPrice = signalCandle.close;
    const atr = calculateAtr(candles, 14);
    const localRisk = type === "pump" ? entryPrice - signalCandle.low : signalCandle.high - entryPrice;
    const riskDistance = Math.max(atr * rules.atrMultiplier, localRisk);
    const sign = type === "pump" ? 1 : -1;
    const stopLoss = type === "pump" ? entryPrice - riskDistance : entryPrice + riskDistance;
    const liquidationVolume60s =
      context?.liquidationVolume60s?.[type === "pump" ? "short" : "long"] ?? 0;
    const priority: SignalPriority =
      liquidationVolume60s >= 100_000
        ? "critical"
        : liquidationVolume60s >= 30_000
          ? "high"
          : "normal";
    const confidence = Math.min(
      99,
      Math.round(
        45 +
          Math.min(22, Math.abs(priceChangePercent) * 5) +
          Math.min(18, (rvol - rules.rvol) * 6) +
          Math.min(8, (candleBodyRatio - rules.bodyRatio) / 4) +
          (priority === "normal" ? 0 : priority === "high" ? 8 : 13)
      )
    );
    const now = Date.now();

    return {
      exchange,
      symbol,
      timeframe,
      mode,
      direction,
      type,
      detectorType: "volume_price",
      priority,
      confidence,
      entryPrice: round(entryPrice, 8),
      stopLoss: round(stopLoss, 8),
      tp1: round(entryPrice + sign * riskDistance * rules.tp1, 8),
      tp2: round(entryPrice + sign * riskDistance * rules.tp2, 8),
      tp3: round(entryPrice + sign * riskDistance * rules.tp3, 8),
      atr: round(atr, 8),
      rvol: round(rvol, 3),
      volumeRatio: round(rvol, 3),
      candleBodyRatio: round(candleBodyRatio, 3),
      btcTrend,
      liquidationVolume60s: round(liquidationVolume60s, 2),
      maePercent: 0,
      mfePercent: 0,
      durationMinutes: 0,
      expiresAt: now + rules.holdMinutes * 60_000,
      priceChangePercent: round(priceChangePercent, 4),
      metadata: {
        riskReward: { tp1: rules.tp1, tp2: rules.tp2, tp3: rules.tp3 },
        atrMultiplier: rules.atrMultiplier,
        candleBodyRatio,
        btcChangePercent,
        liquidationSynergy: liquidationVolume60s >= 30_000,
        priorityScore: Math.min(100, Math.round(50 + liquidationVolume60s / 2_000))
      }
    };
  }

  private claimCooldown(symbol: string): boolean {
    const now = Date.now();
    const key = symbol;
    const cooldownUntil = this.cooldowns.get(key) ?? 0;
    if (now < cooldownUntil) return false;
    this.cooldowns.set(key, now + this.settings.signalCooldownMinutes * 60_000);
    return true;
  }
}
