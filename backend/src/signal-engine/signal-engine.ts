import { randomUUID } from "node:crypto";
import type {
  BtcTrend,
  Candle,
  ExchangeName,
  SignalContext,
  SignalDirection,
  SignalPriority,
  SignalStrategy,
  TerminalSettings,
  Timeframe,
  TradingMode,
  TradingSignal
} from "../types.js";
import { round } from "../utils.js";
import {
  calculateAtr,
  calculateBollingerSnapshot,
  calculateCandleBodyRatio,
  calculateCurrentVolumeRatio,
  calculateEma,
  calculateRsi,
  calculateWickRatio
} from "./indicators.js";
import {
  analyzeMinMaxLiquidityOb,
  type MinMaxAnalysisInput,
  type MinMaxEvaluation
} from "./min-max-liquidity-ob.js";

type StrategyDirection = "long" | "short";

interface StrategyZone {
  source: "order_block" | "fvg";
  low: number;
  high: number;
  startTime: number;
  startIndex: number;
}

interface SmcSetup {
  orderBlock: StrategyZone;
  fairValueGap: StrategyZone;
  impulseLow: number;
  impulseHigh: number;
  retracementRatio: number;
  fibonacciLow: number;
  fibonacciHigh: number;
  touchesOrderBlock: boolean;
  touchesFairValueGap: boolean;
  confirmationWickRatio: number;
}

export interface SignalCandidate {
  exchange: ExchangeName;
  symbol: string;
  timeframe: Timeframe;
  mode: TradingMode;
  direction: SignalDirection;
  type: TradingSignal["type"];
  detectorType: TradingSignal["detectorType"];
  strategy: SignalStrategy;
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

const modeRules = {
  scalp: {
    timeframes: ["1m", "5m"],
    holdMinutes: 30
  },
  swing: {
    timeframes: ["15m", "1h"],
    holdMinutes: 48 * 60
  }
} as const;

const strategyLabels: Record<SignalStrategy, string> = {
  smc_sniper: "SMC Sniper",
  bollinger_breakout: "Bollinger Breakout",
  liquidation_reversal: "Liquidation Reversal",
  min_max_liquidity_ob: "Min/Max Liquidity & OB Buffer"
};

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

function isSupportedTimeframe(values: readonly Timeframe[], timeframe: Timeframe): boolean {
  return values.includes(timeframe);
}

function zoneTouches(candle: Candle, zone: StrategyZone): boolean {
  return candle.low <= zone.high && candle.high >= zone.low;
}

function isZoneUnmitigated(
  candles: readonly Candle[],
  startIndex: number,
  endIndex: number,
  direction: StrategyDirection,
  zone: StrategyZone
): boolean {
  for (let index = Math.max(0, startIndex); index <= Math.min(endIndex, candles.length - 1); index += 1) {
    const candle = candles[index];
    const invalidated = direction === "long"
      ? candle.close < zone.low
      : candle.close > zone.high;
    const mitigated = direction === "long"
      ? candle.low <= zone.high && candle.close >= zone.high
      : candle.high >= zone.low && candle.close <= zone.low;
    if (invalidated || mitigated) return false;
  }
  return true;
}

function findRecentOrderBlock(
  candles: readonly Candle[],
  currentIndex: number,
  direction: StrategyDirection,
  lookback = 25
): StrategyZone | undefined {
  for (let endIndex = currentIndex - 2; endIndex >= Math.max(3, currentIndex - lookback); endIndex -= 1) {
    for (const movementLength of [2, 3]) {
      const movementStart = endIndex - movementLength + 1;
      if (movementStart < 1) continue;
      const movement = candles.slice(movementStart, endIndex + 1);
      const movementPercent = movement[0].open > 0
        ? ((movement.at(-1)!.close - movement[0].open) / movement[0].open) * 100
        : 0;
      const directionalCandles = movement.filter((candle) =>
        direction === "long" ? candle.close > candle.open : candle.close < candle.open
      ).length;
      const directionalMove = direction === "long" ? movementPercent >= 0.35 : movementPercent <= -0.35;
      if (!directionalMove || directionalCandles < Math.ceil(movement.length * 0.6)) continue;

      const candidateIndex = movementStart - 1;
      const candidate = candles[candidateIndex];
      const isOpposite = direction === "long"
        ? candidate.close < candidate.open
        : candidate.close > candidate.open;
      if (!isOpposite) continue;

      const zone: StrategyZone = {
        source: "order_block",
        low: direction === "long" ? candidate.low : Math.min(candidate.open, candidate.close),
        high: direction === "long" ? Math.max(candidate.open, candidate.close) : candidate.high,
        startTime: candidate.time,
        startIndex: candidateIndex
      };
      if (isZoneUnmitigated(candles, endIndex + 1, currentIndex - 1, direction, zone)) return zone;
    }
  }
  return undefined;
}

function findRecentFairValueGap(
  candles: readonly Candle[],
  currentIndex: number,
  direction: StrategyDirection,
  lookback = 25
): StrategyZone | undefined {
  for (let index = currentIndex - 1; index >= Math.max(2, currentIndex - lookback); index -= 1) {
    const first = candles[index - 2];
    const third = candles[index];
    const bullishGap = third.low > first.high;
    const bearishGap = third.high < first.low;
    if (direction === "long" ? !bullishGap : !bearishGap) continue;

    const zone: StrategyZone = {
      source: "fvg",
      low: bullishGap ? first.high : third.high,
      high: bullishGap ? third.low : first.low,
      startTime: first.time,
      startIndex: index - 2
    };
    const minimumGap = zone.low * 0.00015;
    if (zone.high - zone.low < minimumGap) continue;
    if (isZoneUnmitigated(candles, index + 1, currentIndex - 1, direction, zone)) return zone;
  }
  return undefined;
}

function findSmcSetup(
  candles: readonly Candle[],
  direction: StrategyDirection
): SmcSetup | undefined {
  const currentIndex = candles.length - 1;
  const signalCandle = candles[currentIndex];
  const orderBlock = findRecentOrderBlock(candles, currentIndex, direction);
  const fairValueGap = findRecentFairValueGap(candles, currentIndex, direction);
  if (!orderBlock || !fairValueGap) return undefined;

  const windowStart = Math.max(0, currentIndex - 30);
  let extremeIndex = windowStart;
  for (let index = windowStart; index < currentIndex; index += 1) {
    const current = candles[index];
    const extreme = candles[extremeIndex];
    if (direction === "long" ? current.high > extreme.high : current.low < extreme.low) {
      extremeIndex = index;
    }
  }

  let pullbackIndex = windowStart;
  for (let index = windowStart; index <= extremeIndex; index += 1) {
    const current = candles[index];
    const pullback = candles[pullbackIndex];
    if (direction === "long" ? current.low < pullback.low : current.high > pullback.high) {
      pullbackIndex = index;
    }
  }
  if (Math.abs(extremeIndex - pullbackIndex) < 2) return undefined;

  const impulseLow = Math.min(candles[pullbackIndex].low, candles[extremeIndex].low);
  const impulseHigh = Math.max(candles[pullbackIndex].high, candles[extremeIndex].high);
  const impulseRange = impulseHigh - impulseLow;
  if (impulseRange <= 0) return undefined;

  const retracementRatio = direction === "long"
    ? (impulseHigh - signalCandle.close) / impulseRange
    : (signalCandle.close - impulseLow) / impulseRange;
  if (retracementRatio < 0.5 || retracementRatio > 0.618) return undefined;

  const confirmationWickRatio = calculateWickRatio(signalCandle, direction === "long" ? "pump" : "dump");
  const confirmedClose = direction === "long"
    ? signalCandle.close > signalCandle.open
    : signalCandle.close < signalCandle.open;
  if (!confirmedClose && confirmationWickRatio < 0.4) return undefined;

  const touchesOrderBlock = zoneTouches(signalCandle, orderBlock);
  const touchesFairValueGap = zoneTouches(signalCandle, fairValueGap);
  if (!touchesOrderBlock && !touchesFairValueGap) return undefined;

  return {
    orderBlock,
    fairValueGap,
    impulseLow,
    impulseHigh,
    retracementRatio,
    fibonacciLow: direction === "long"
      ? impulseHigh - impulseRange * 0.618
      : impulseLow + impulseRange * 0.5,
    fibonacciHigh: direction === "long"
      ? impulseHigh - impulseRange * 0.5
      : impulseLow + impulseRange * 0.618,
    touchesOrderBlock,
    touchesFairValueGap,
    confirmationWickRatio
  };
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
    candles: Candle[],
    context?: SignalContext,
    minMaxAnalysis?: MinMaxAnalysisInput
  ): TradingSignal | undefined {
    const candidate = this.findCandidate(exchange, symbol, timeframe, candles, context, minMaxAnalysis);
    return candidate ? this.emitCandidate(candidate) : undefined;
  }

  createLiquidationReversalSignal(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[],
    context: SignalContext
  ): TradingSignal | undefined {
    const candidate = this.findLiquidationReversalCandidate(
      exchange,
      symbol,
      timeframe,
      candles,
      context
    );
    return candidate ? this.emitCandidate(candidate) : undefined;
  }

  private emitCandidate(candidate: SignalCandidate): TradingSignal | undefined {
    if (!this.claimCooldown(candidate.symbol)) return undefined;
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

  private findCandidate(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[],
    context?: SignalContext,
    minMaxAnalysis?: MinMaxAnalysisInput
  ): SignalCandidate | undefined {
    const rules = modeRules[this.settings.mode];
    if (!isSupportedTimeframe(rules.timeframes, timeframe) || candles.length < 41) return undefined;

    const signalContext: SignalContext = context ?? {
      btcTrend: "neutral",
      btcChangePercent: 0,
      liquidationVolume60s: { long: 0, short: 0 }
    };
    const candidates = [
      this.findSmcSniperCandidate(exchange, symbol, timeframe, candles, signalContext),
      this.findBollingerBreakoutCandidate(exchange, symbol, timeframe, candles, signalContext),
      this.findLiquidationReversalCandidate(exchange, symbol, timeframe, candles, signalContext),
      this.findMinMaxLiquidityCandidate(exchange, symbol, minMaxAnalysis, signalContext)
    ].filter(
      (candidate): candidate is SignalCandidate =>
        candidate !== undefined &&
        this.isBtcContextCompatible(symbol, candidate.type, signalContext)
    );

    return candidates.sort((left, right) => {
      const priorityWeight = { critical: 30, high: 15, normal: 0 } as const;
      return (
        right.confidence + priorityWeight[right.priority] -
        left.confidence - priorityWeight[left.priority]
      );
    })[0];
  }

  private findSmcSniperCandidate(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[],
    context: SignalContext
  ): SignalCandidate | undefined {
    const longSetup = findSmcSetup(candles, "long");
    const shortSetup = findSmcSetup(candles, "short");
    const direction: StrategyDirection | undefined = longSetup ? "long" : shortSetup ? "short" : undefined;
    const setup = direction === "long" ? longSetup : shortSetup;
    if (!direction || !setup) return undefined;

    const signalCandle = candles.at(-1)!;
    const entryPrice = signalCandle.close;
    const atr = calculateAtr(candles, 14);
    const bufferedBoundary = direction === "long"
      ? setup.orderBlock.low * 0.998
      : setup.orderBlock.high * 1.002;
    const boundaryRisk = direction === "long"
      ? entryPrice - bufferedBoundary
      : bufferedBoundary - entryPrice;
    const riskDistance = Math.max(boundaryRisk, atr * 1.2, entryPrice * 0.0005);
    const sign = direction === "long" ? 1 : -1;
    const stopLoss = entryPrice - sign * riskDistance;
    const tp1 = entryPrice + sign * riskDistance * 2.5;
    const tp2 = entryPrice + sign * riskDistance * 4;
    const rvol = calculateCurrentVolumeRatio(candles, 30);
    const candleBodyRatio = calculateCandleBodyRatio(signalCandle);
    const liquidationVolume60s = direction === "long"
      ? context.liquidationVolume60s.short
      : context.liquidationVolume60s.long;
    const fibCenter = (setup.fibonacciLow + setup.fibonacciHigh) / 2;
    const fibDistance = Math.abs(entryPrice - fibCenter);
    const fibPrecision = 1 - clamp(
      fibDistance / Math.max(Number.EPSILON, setup.fibonacciHigh - setup.fibonacciLow),
      0,
      1
    );
    const confidence = Math.min(
      99,
      Math.round(
        52 +
        fibPrecision * 18 +
        (setup.touchesOrderBlock && setup.touchesFairValueGap ? 10 : 5) +
        setup.confirmationWickRatio * 10 +
        (liquidationVolume60s >= 30_000 ? 8 : 0)
      )
    );

    return this.buildCandidate({
      exchange,
      symbol,
      timeframe,
      type: direction === "long" ? "pump" : "dump",
      direction: direction === "long" ? "pump" : "dump",
      detectorType: "volume_price",
      strategy: "smc_sniper",
      confidence,
      entryPrice,
      stopLoss,
      tp1,
      tp2,
      atr,
      rvol,
      candleBodyRatio,
      btcTrend: context.btcTrend,
      liquidationVolume60s,
      priceChangePercent: ((entryPrice - setup.impulseLow) / setup.impulseLow) * 100,
      metadata: {
        strategyLabel: strategyLabels.smc_sniper,
        riskReward: { tp1: 2.5, tp2: 4 },
        atrMultiplier: 1.2,
        stopBufferPercent: 0.2,
        orderBlock: setup.orderBlock,
        fairValueGap: setup.fairValueGap,
        fibonacciZone: { low: setup.fibonacciLow, high: setup.fibonacciHigh },
        retracementRatio: round(setup.retracementRatio, 4),
        touchesOrderBlock: setup.touchesOrderBlock,
        touchesFairValueGap: setup.touchesFairValueGap,
        confirmationWickRatio: round(setup.confirmationWickRatio, 4),
        positionManagement: "close_50_percent_at_tp1",
        liquidationSynergy: liquidationVolume60s >= 30_000
      }
    });
  }

  private findMinMaxLiquidityCandidate(
    exchange: ExchangeName,
    symbol: string,
    analysis: MinMaxAnalysisInput | undefined,
    context: SignalContext
  ): SignalCandidate | undefined {
    if (!analysis) return undefined;
    const evaluation: MinMaxEvaluation = analyzeMinMaxLiquidityOb({
      ...analysis,
      liquidationVolume60s: context.liquidationVolume60s,
      consecutiveStops: context.consecutiveStops
    });
    const trade = evaluation.trade;
    const setup = evaluation.setup;
    if (!trade || !setup) return undefined;
    const executionCandle = analysis.executionCandles.at(-1)!;
    const rvol = calculateCurrentVolumeRatio([...analysis.executionCandles], 20);
    const candleBodyRatio = calculateCandleBodyRatio(executionCandle);
    const liquidationVolume60s = trade.direction === "long"
      ? context.liquidationVolume60s.short
      : context.liquidationVolume60s.long;
    const confidence = Math.min(
      99,
      Math.round(
        68 +
        (setup.grade === "A++ Prime" ? 16 : setup.grade === "A+" ? 10 : 5) +
        (setup.swept ? 6 : 0) +
        (setup.choch ? 6 : 0) +
        Math.min(8, trade.riskReward / 2)
      )
    );
    return this.buildCandidate({
      exchange,
      symbol,
      timeframe: "15m",
      mode: "swing",
      type: trade.direction === "long" ? "pump" : "dump",
      direction: trade.direction === "long" ? "pump" : "dump",
      detectorType: "volume_price",
      strategy: "min_max_liquidity_ob",
      confidence,
      entryPrice: trade.entryPrice,
      stopLoss: trade.stopLoss,
      tp1: trade.tp1,
      tp2: trade.tp2,
      tp3: trade.tp3,
      atr: analysis.rangeCandles.length > 1 ? calculateAtr([...analysis.rangeCandles], 14) : trade.bufferDelta,
      rvol,
      candleBodyRatio,
      btcTrend: context.btcTrend,
      liquidationVolume60s,
      priceChangePercent: ((executionCandle.close - executionCandle.open) / executionCandle.open) * 100,
      metadata: {
        strategyLabel: strategyLabels.min_max_liquidity_ob,
        fsmState: evaluation.state,
        setup: evaluation.setup,
        grade: setup.grade,
        zone: evaluation.zone,
        previousDay: evaluation.previousDay,
        bufferDelta: trade.bufferDelta,
        beOffsetDelta: trade.beOffsetDelta,
        breakevenStop: trade.breakevenStop,
        targetAllocation: trade.targetAllocation,
        riskReward: trade.riskReward,
        equalLiquidity: evaluation.equalLiquidity,
        orderBlocks: evaluation.orderBlocks,
        fairValueGaps: evaluation.fairValueGaps,
        liquidationSynergy: liquidationVolume60s >= 20_000
      }
    });
  }

  private findBollingerBreakoutCandidate(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[],
    context: SignalContext
  ): SignalCandidate | undefined {
    const currentIndex = candles.length - 1;
    const signalCandle = candles[currentIndex];
    const band = calculateBollingerSnapshot(candles, currentIndex);
    const previousBandwidths = Array.from({ length: 20 }, (_, offset) =>
      calculateBollingerSnapshot(candles, currentIndex - 1 - offset)?.bandwidth
    );
    if (!band || previousBandwidths.some((value) => value === undefined)) return undefined;

    const bandwidthValues = previousBandwidths as number[];
    const previousBandwidth = bandwidthValues[0];
    const squeezeBandwidth = Math.min(...bandwidthValues);
    const isSqueezed = previousBandwidth <= squeezeBandwidth + Number.EPSILON;
    if (!isSqueezed) return undefined;

    const rvol = calculateCurrentVolumeRatio(candles, 20);
    const candleBodyRatio = calculateCandleBodyRatio(signalCandle);
    const ema20 = calculateEma(candles.map((candle) => candle.close), 20);
    const longBreakout = signalCandle.close > band.upper && signalCandle.close > ema20;
    const shortBreakout = signalCandle.close < band.lower && signalCandle.close < ema20;
    if ((!longBreakout && !shortBreakout) || rvol < 2.5 || candleBodyRatio < 65) return undefined;

    const direction: StrategyDirection = longBreakout ? "long" : "short";
    const type: TradingSignal["type"] = direction === "long" ? "pump" : "dump";
    const entryPrice = signalCandle.close;
    const atr = calculateAtr(candles, 14);
    const riskDistance = Math.max(Math.abs(entryPrice - band.middle), atr * 1.5);
    const sign = direction === "long" ? 1 : -1;
    const stopLoss = entryPrice - sign * riskDistance;
    const tp1 = entryPrice + sign * riskDistance * 2;
    const tp2 = entryPrice + sign * riskDistance * 3.5;
    const liquidationVolume60s = direction === "long"
      ? context.liquidationVolume60s.short
      : context.liquidationVolume60s.long;
    const confidence = Math.min(
      99,
      Math.round(
        58 +
        Math.min(14, (rvol - 2.5) * 4) +
        Math.min(10, (candleBodyRatio - 65) / 3.5) +
        (liquidationVolume60s >= 30_000 ? 8 : 0)
      )
    );

    return this.buildCandidate({
      exchange,
      symbol,
      timeframe,
      type,
      direction: type,
      detectorType: "volume_price",
      strategy: "bollinger_breakout",
      confidence,
      entryPrice,
      stopLoss,
      tp1,
      tp2,
      atr,
      rvol,
      candleBodyRatio,
      btcTrend: context.btcTrend,
      liquidationVolume60s,
      priceChangePercent: ((signalCandle.close - signalCandle.open) / signalCandle.open) * 100,
      metadata: {
        strategyLabel: strategyLabels.bollinger_breakout,
        riskReward: { tp1: 2, tp2: 3.5 },
        atrMultiplier: 1.5,
        riskBasis: "max_middle_distance_or_atr",
        bollinger: {
          upper: round(band.upper, 8),
          middle: round(band.middle, 8),
          lower: round(band.lower, 8),
          bandwidth: round(band.bandwidth, 6),
          squeezeBandwidth: round(squeezeBandwidth, 6)
        },
        volumeBaselinePeriod: 20,
        liquidationSynergy: liquidationVolume60s >= 30_000
      }
    });
  }

  private findLiquidationReversalCandidate(
    exchange: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    candles: Candle[],
    context: SignalContext
  ): SignalCandidate | undefined {
    const signalCandle = candles.at(-1)!;
    const rsi = calculateRsi(candles, 14);
    const band = calculateBollingerSnapshot(candles, candles.length - 1);
    if (rsi === undefined || !band) return undefined;

    const longCascade = context.liquidationVolume60s.long;
    const shortCascade = context.liquidationVolume60s.short;
    const longReversal = longCascade >= 40_000 && rsi <= 28;
    const shortReversal = shortCascade >= 40_000 && rsi >= 72;
    if (!longReversal && !shortReversal) return undefined;

    const direction: StrategyDirection = longReversal ? "long" : "short";
    const wickRatio = calculateWickRatio(signalCandle, direction === "long" ? "pump" : "dump");
    if (wickRatio < 0.5) return undefined;

    const type: TradingSignal["type"] = direction === "long" ? "pump" : "dump";
    const entryPrice = signalCandle.close;
    const stopLoss = direction === "long"
      ? signalCandle.low * 0.998
      : signalCandle.high * 1.002;
    const riskDistance = Math.max(
      direction === "long" ? entryPrice - stopLoss : stopLoss - entryPrice,
      entryPrice * 0.0005
    );
    const sign = direction === "long" ? 1 : -1;
    const ema50 = calculateEma(candles.map((candle) => candle.close), 50);
    const tp1Targets = [ema50, band.middle].filter((target) =>
      direction === "long" ? target > entryPrice : target < entryPrice
    );
    const tp1 = tp1Targets.length > 0
      ? direction === "long" ? Math.min(...tp1Targets) : Math.max(...tp1Targets)
      : entryPrice + sign * riskDistance;
    const tp1Source = tp1Targets.length > 0
      ? Math.abs(tp1 - ema50) < Number.EPSILON ? "ema50" : "bollinger_middle"
      : "risk_fallback";
    const oppositeBand = direction === "long" ? band.upper : band.lower;
    const oppositeReward = Math.abs(oppositeBand - entryPrice) / riskDistance;
    const tp2 = oppositeReward >= 3 && Math.abs(oppositeBand - tp1) > 0
      ? oppositeBand
      : entryPrice + sign * riskDistance * 3;
    const liquidationVolume60s = direction === "long" ? longCascade : shortCascade;
    const confidence = Math.min(
      99,
      Math.round(
        55 +
        (direction === "long" ? (28 - rsi) : (rsi - 72)) * 1.2 +
        wickRatio * 18 +
        Math.min(12, liquidationVolume60s / 10_000)
      )
    );

    return this.buildCandidate({
      exchange,
      symbol,
      timeframe,
      type,
      direction: direction === "long" ? "liquidation_rebound" : "dump",
      detectorType: "liquidation_cascade",
      strategy: "liquidation_reversal",
      confidence,
      entryPrice,
      stopLoss,
      tp1,
      tp2,
      atr: riskDistance / 1.2,
      rvol: calculateCurrentVolumeRatio(candles, 20),
      candleBodyRatio: calculateCandleBodyRatio(signalCandle),
      btcTrend: context.btcTrend,
      liquidationVolume60s,
      priceChangePercent: ((signalCandle.close - signalCandle.open) / signalCandle.open) * 100,
      metadata: {
        strategyLabel: strategyLabels.liquidation_reversal,
        rsi14: round(rsi, 3),
        wickRatio: round(wickRatio, 4),
        stopBufferPercent: 0.2,
        tp1Source,
        ema50: round(ema50, 8),
        bollingerMiddle: round(band.middle, 8),
        bollingerUpper: round(band.upper, 8),
        bollingerLower: round(band.lower, 8),
        liquidationCascadeNotionalUsdt: round(liquidationVolume60s, 2),
        positionManagement: "scale_out_into_mean_reversion_target"
      }
    });
  }

  private isBtcContextCompatible(
    symbol: string,
    type: TradingSignal["type"],
    context: SignalContext
  ): boolean {
    if (this.settings.mode !== "swing" || symbol.split("/")[0] === "BTC") return true;
    return type === "pump"
      ? context.btcTrend === "bullish" && context.btcChangePercent >= -0.3
      : context.btcTrend === "bearish" && context.btcChangePercent <= 0.3;
  }

  private buildCandidate(input: {
    exchange: ExchangeName;
    symbol: string;
    timeframe: Timeframe;
    type: TradingSignal["type"];
    direction: SignalDirection;
    detectorType: TradingSignal["detectorType"];
    strategy: SignalStrategy;
    confidence: number;
    entryPrice: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
    tp3?: number;
    atr: number;
    rvol: number;
    candleBodyRatio: number;
    btcTrend: BtcTrend;
    liquidationVolume60s: number;
    priceChangePercent: number;
    mode?: TradingMode;
    metadata: Record<string, unknown>;
  }): SignalCandidate {
    const now = Date.now();
    const mode = input.mode ?? this.settings.mode;
    const liquidationVolume60s = round(input.liquidationVolume60s, 2);
    const priority: SignalPriority =
      liquidationVolume60s >= 100_000
        ? "critical"
        : liquidationVolume60s >= 30_000
          ? "high"
          : "normal";
    return {
      exchange: input.exchange,
      symbol: input.symbol,
      timeframe: input.timeframe,
      mode,
      direction: input.direction,
      type: input.type,
      detectorType: input.detectorType,
      strategy: input.strategy,
      priority,
      confidence: Math.round(clamp(input.confidence, 0, 99)),
      entryPrice: round(input.entryPrice, 8),
      stopLoss: round(input.stopLoss, 8),
      tp1: round(input.tp1, 8),
      tp2: round(input.tp2, 8),
      tp3: round(input.tp3 ?? input.tp2, 8),
      atr: round(input.atr, 8),
      rvol: round(input.rvol, 3),
      volumeRatio: round(input.rvol, 3),
      candleBodyRatio: round(input.candleBodyRatio, 3),
      btcTrend: input.btcTrend,
      liquidationVolume60s,
      maePercent: 0,
      mfePercent: 0,
      durationMinutes: 0,
      expiresAt: now + modeRules[mode].holdMinutes * 60_000,
      priceChangePercent: round(input.priceChangePercent, 4),
      metadata: {
        ...input.metadata,
        priorityScore: Math.min(100, Math.round(50 + liquidationVolume60s / 2_000))
      }
    };
  }

  private claimCooldown(symbol: string): boolean {
    const now = Date.now();
    const cooldownUntil = this.cooldowns.get(symbol) ?? 0;
    if (now < cooldownUntil) return false;
    this.cooldowns.set(symbol, now + this.settings.signalCooldownMinutes * 60_000);
    return true;
  }
}
