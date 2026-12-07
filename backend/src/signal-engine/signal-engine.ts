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
  calculateVolumeRatioAt,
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
  impulseRvol?: number;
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

export interface SmcTargetPlan {
  tp1: number;
  tp2: number;
  tp3: number;
  breakevenStop: number;
  beOffsetDelta: number;
  riskReward: { tp1: number; tp2: number; tp3: number };
  targetAllocation: { tp1: number; tp2: number; tp3: number };
  targetSources: {
    tp1: "eq_pool" | "swing" | "risk_floor";
    tp2: "opposing_order_block" | "senior_fvg" | "risk_target";
    tp3: "impulse_projection";
  };
  structuralTargets: {
    tp1RawPrice?: number;
    tp2RawPrice?: number;
    tp3RawPrice: number;
  };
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

const MIN_SIGNAL_CONFIDENCE = 68;
const MIN_ENTRY_RVOL = 0.8;
const MIN_BREAKOUT_RVOL = 2.2;
const MIN_REVERSAL_LIQUIDATION_USDT = 10_000;

export function isHtfTrendCompatible(
  type: TradingSignal["type"],
  context: SignalContext
): boolean {
  const htf = context.htf;
  if (!htf || !Number.isFinite(htf.price) || !Number.isFinite(htf.ema200)) return false;
  return type === "pump" ? htf.price > htf.ema200 : htf.price < htf.ema200;
}

export function calculateAntiNoiseRiskDistance(
  structuralDistance: number,
  entryPrice: number,
  atr: number
): number {
  return Math.max(
    Math.abs(structuralDistance) + Math.abs(entryPrice) * 0.0035,
    Math.abs(atr) * 1.8,
    Math.abs(entryPrice) * 0.008
  );
}

function opposingLiquidationVolume(
  context: SignalContext,
  type: TradingSignal["type"]
): number {
  const volumes = context.liquidationVolume180s ?? context.liquidationVolume60s;
  return type === "pump" ? volumes.short : volumes.long;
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
        startIndex: candidateIndex,
        impulseRvol: calculateVolumeRatioAt(candles, endIndex, 30)
      };
      if (
        (zone.impulseRvol ?? 0) >= 1.8 &&
        isZoneUnmitigated(candles, endIndex + 1, currentIndex - 1, direction, zone)
      ) {
        return zone;
      }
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

function clampNumber(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function findPivotValues(
  candles: readonly Candle[],
  side: "high" | "low",
  currentIndex: number,
  pivotBars = 2
): Array<{ price: number; time: number; index: number }> {
  const values: Array<{ price: number; time: number; index: number }> = [];
  const end = Math.min(currentIndex - pivotBars, candles.length - 1 - pivotBars);
  for (let index = pivotBars; index <= end; index += 1) {
    const window = candles.slice(index - pivotBars, index + pivotBars + 1);
    const price = candles[index][side];
    const isPivot = side === "high"
      ? window.every((candle) => price >= candle.high)
      : window.every((candle) => price <= candle.low);
    if (isPivot) values.push({ price, time: candles[index].time, index });
  }
  return values;
}

function detectEqualLiquidityTargets(
  candles: readonly Candle[],
  direction: StrategyDirection,
  currentIndex: number,
  atr: number,
  entryPrice: number
): Array<{ price: number; source: "eq_pool" }> {
  const side = direction === "long" ? "high" : "low";
  const kind = direction === "long" ? "EQH" : "EQL";
  const pivots = findPivotValues(candles, side, currentIndex);
  const tolerance = Math.max(atr * 0.12, entryPrice * 0.0005);
  const targets: Array<{ price: number; source: "eq_pool" }> = [];
  for (let firstIndex = 0; firstIndex < pivots.length - 1; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < pivots.length; secondIndex += 1) {
      const first = pivots[firstIndex];
      const second = pivots[secondIndex];
      if (Math.abs(first.price - second.price) > tolerance) continue;
      const poolPrice = (first.price + second.price) / 2;
      const afterSecond = candles.slice(second.index + 1);
      const swept = afterSecond.some((candle) =>
        kind === "EQH"
          ? candle.high > poolPrice + tolerance && candle.close < poolPrice
          : candle.low < poolPrice - tolerance && candle.close > poolPrice
      );
      if (!swept) targets.push({ price: poolPrice, source: "eq_pool" });
      break;
    }
  }
  return targets;
}

function calculateTakerDominance(candles: readonly Candle[]): number {
  const window = candles.slice(-10);
  if (window.length === 0) return 0.5;
  const marked = window.filter((candle) =>
    typeof candle.quoteVolume === "number" &&
    candle.quoteVolume > 0 &&
    typeof candle.takerBuyQuoteVolume === "number"
  );
  if (marked.length > 0) {
    const quoteVolume = marked.reduce((sum, candle) => sum + (candle.quoteVolume ?? 0), 0);
    const buyVolume = marked.reduce((sum, candle) => sum + (candle.takerBuyQuoteVolume ?? 0), 0);
    return quoteVolume > 0 ? clampNumber(buyVolume / quoteVolume, 0, 1) : 0.5;
  }
  const ratios = window.map((candle) => {
    const range = candle.high - candle.low;
    return range > 0 ? clampNumber((candle.close - candle.low) / range, 0, 1) : 0.5;
  });
  return ratios.reduce((sum, value) => sum + value, 0) / ratios.length;
}

function readMetadataNumber(metadata: Record<string, unknown>, key: string): number | undefined {
  const value = metadata[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function calculateSmcTargetPlan(
  candles: readonly Candle[],
  direction: StrategyDirection,
  entryPrice: number,
  riskDistance: number,
  atr: number,
  setup: SmcSetup
): SmcTargetPlan {
  const sign = direction === "long" ? 1 : -1;
  const currentIndex = candles.length - 1;
  const tp1Candidates = [
    ...findPivotValues(candles, direction === "long" ? "high" : "low", currentIndex)
      .map((point) => ({ price: point.price, source: "swing" as const })),
    ...detectEqualLiquidityTargets(candles, direction, currentIndex, atr, entryPrice)
  ].filter((candidate) =>
    direction === "long" ? candidate.price > entryPrice : candidate.price < entryPrice
  );
  const nearestTp1 = tp1Candidates.sort((left, right) =>
    Math.abs(left.price - entryPrice) - Math.abs(right.price - entryPrice)
  )[0];
  const rawTp1Reward = nearestTp1 ? Math.abs(nearestTp1.price - entryPrice) / riskDistance : 0;
  const tp1Reward = nearestTp1
    ? rawTp1Reward < 1.5 ? 1.8 : clampNumber(rawTp1Reward, 1.5, 2.8)
    : 1.8;
  const tp1 = entryPrice + sign * riskDistance * tp1Reward;

  const opposingDirection: StrategyDirection = direction === "long" ? "short" : "long";
  const targetZones = [
    findRecentOrderBlock(candles, currentIndex, opposingDirection, 60),
    findRecentFairValueGap(candles, currentIndex, opposingDirection, 60)
  ].filter((zone): zone is StrategyZone => Boolean(zone));
  const targetCandidates = targetZones.map((zone) => ({
    zone,
    price: direction === "long" ? zone.high : zone.low
  })).filter((candidate) =>
    direction === "long" ? candidate.price > entryPrice : candidate.price < entryPrice
  );
  const desiredTp2 = entryPrice + sign * riskDistance * 3.25;
  const tp2Candidate = targetCandidates.sort((left, right) =>
    Math.abs(left.price - desiredTp2) - Math.abs(right.price - desiredTp2)
  )[0];
  const tp2Reward = tp2Candidate
    ? clampNumber(Math.abs(tp2Candidate.price - entryPrice) / riskDistance, 3, 3.5)
    : 3.25;
  const tp2 = entryPrice + sign * riskDistance * tp2Reward;

  const impulseProjection = direction === "long"
    ? entryPrice + setup.impulseHigh - setup.impulseLow
    : entryPrice - (setup.impulseHigh - setup.impulseLow);
  const projectedTp3Reward = Math.abs(impulseProjection - entryPrice) / riskDistance;
  const tp3Reward = clampNumber(
    Number.isFinite(projectedTp3Reward) && projectedTp3Reward > 0 ? projectedTp3Reward : 4.75,
    4.5,
    5
  );
  const tp3 = entryPrice + sign * riskDistance * tp3Reward;
  const beOffsetDelta = Math.max(atr * 0.05, entryPrice * 0.0001);
  return {
    tp1,
    tp2,
    tp3,
    breakevenStop: entryPrice + sign * beOffsetDelta,
    beOffsetDelta,
    riskReward: { tp1: tp1Reward, tp2: tp2Reward, tp3: tp3Reward },
    targetAllocation: { tp1: 40, tp2: 40, tp3: 20 },
    targetSources: {
      tp1: nearestTp1?.source ?? "risk_floor",
      tp2: tp2Candidate?.zone.source === "order_block"
        ? "opposing_order_block"
        : tp2Candidate ? "senior_fvg" : "risk_target",
      tp3: "impulse_projection"
    },
    structuralTargets: {
      tp1RawPrice: nearestTp1?.price,
      tp2RawPrice: tp2Candidate?.price,
      tp3RawPrice: impulseProjection
    }
  };
}

export function selectSmcDirectionalCandidate(
  candidates: readonly SignalCandidate[],
  mode: TradingMode,
  btcTrend: BtcTrend
): SignalCandidate | undefined {
  if (candidates.length === 0) return undefined;
  const ranked = candidates.map((candidate) => {
    const metadata = candidate.metadata;
    const takerDominance = readMetadataNumber(metadata, "takerDominance") ?? 0.5;
    const recency = readMetadataNumber(metadata, "setupRecency") ?? 0;
    const btcAlignment = mode === "swing" && (
      (candidate.type === "pump" && btcTrend === "bullish") ||
      (candidate.type === "dump" && btcTrend === "bearish")
    ) ? 1 : 0;
    return { candidate, takerDominance, recency, btcAlignment };
  });
  ranked.sort((left, right) => {
    if (right.candidate.confidence !== left.candidate.confidence) {
      return right.candidate.confidence - left.candidate.confidence;
    }
    if (right.btcAlignment !== left.btcAlignment) return right.btcAlignment - left.btcAlignment;
    if (right.takerDominance !== left.takerDominance) return right.takerDominance - left.takerDominance;
    return right.recency - left.recency;
  });
  return ranked[0]?.candidate;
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

  banSymbol(symbol: string, minutes = 240): void {
    const now = Date.now();
    const until = now + minutes * 60_000;
    this.cooldowns.set(symbol, Math.max(this.cooldowns.get(symbol) ?? 0, until));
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
    return candidate && this.isCandidateEligible(candidate, context)
      ? this.emitCandidate(candidate)
      : undefined;
  }

  private emitCandidate(candidate: SignalCandidate): TradingSignal | undefined {
    const minimumRvol = candidate.strategy === "bollinger_breakout"
      ? MIN_BREAKOUT_RVOL
      : MIN_ENTRY_RVOL;
    if (candidate.confidence < MIN_SIGNAL_CONFIDENCE || candidate.rvol < minimumRvol) {
      return undefined;
    }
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
        this.isCandidateEligible(candidate, signalContext) &&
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

  private isCandidateEligible(candidate: SignalCandidate, context: SignalContext): boolean {
    const minimumRvol = candidate.strategy === "bollinger_breakout"
      ? MIN_BREAKOUT_RVOL
      : MIN_ENTRY_RVOL;
    if (candidate.confidence < MIN_SIGNAL_CONFIDENCE || candidate.rvol < minimumRvol) return false;
    if (!isHtfTrendCompatible(candidate.type, context)) return false;
    if (
      candidate.strategy === "liquidation_reversal" &&
      opposingLiquidationVolume(context, candidate.type) < MIN_REVERSAL_LIQUIDATION_USDT
    ) {
      return false;
    }
    return true;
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
    const directionalSetups = [
      { direction: "long" as const, setup: longSetup },
      { direction: "short" as const, setup: shortSetup }
    ].filter((entry): entry is { direction: StrategyDirection; setup: SmcSetup } =>
      entry.setup !== undefined
    );
    const takerBuyRatio = calculateTakerDominance(candles);
    const candidates = directionalSetups.map(({ direction, setup }) => {
      const signalCandle = candles.at(-1)!;
      const entryPrice = signalCandle.close;
      const atr = calculateAtr(candles, 14);
      const structuralDistance = direction === "long"
        ? entryPrice - setup.orderBlock.low
        : setup.orderBlock.high - entryPrice;
      const riskDistance = calculateAntiNoiseRiskDistance(structuralDistance, entryPrice, atr);
      const sign = direction === "long" ? 1 : -1;
      const stopLoss = entryPrice - sign * riskDistance;
      const targetPlan = calculateSmcTargetPlan(candles, direction, entryPrice, riskDistance, atr, setup);
      const rvol = calculateCurrentVolumeRatio(candles, 30);
      const candleBodyRatio = calculateCandleBodyRatio(signalCandle);
      const liquidationVolume60s = direction === "long"
        ? context.liquidationVolume60s.short
        : context.liquidationVolume60s.long;
      const liquidationVolume180s = direction === "long"
        ? context.liquidationVolume180s?.short ?? liquidationVolume60s
        : context.liquidationVolume180s?.long ?? liquidationVolume60s;
      const liquidationBonus = liquidationVolume180s >= 20_000;
      const directionalTakerDominance = direction === "long" ? takerBuyRatio : 1 - takerBuyRatio;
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
          (liquidationBonus ? 12 : 0) +
          Math.max(0, directionalTakerDominance - 0.5) * 10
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
        tp1: targetPlan.tp1,
        tp2: targetPlan.tp2,
        tp3: targetPlan.tp3,
        atr,
        rvol,
        candleBodyRatio,
        btcTrend: context.btcTrend,
        liquidationVolume60s,
        priceChangePercent: ((entryPrice - setup.impulseLow) / setup.impulseLow) * 100,
        metadata: {
          strategyLabel: strategyLabels.smc_sniper,
          riskReward: targetPlan.riskReward,
          targetAllocation: targetPlan.targetAllocation,
          targetSources: targetPlan.targetSources,
          structuralTargets: targetPlan.structuralTargets,
          breakevenStop: round(targetPlan.breakevenStop, 8),
          beOffsetDelta: round(targetPlan.beOffsetDelta, 8),
          atrMultiplier: 1.8,
          stopBufferPercent: 0.35,
          minimumStopPercent: 0.8,
          riskDistance: round(riskDistance, 8),
          orderBlock: setup.orderBlock,
          fairValueGap: setup.fairValueGap,
          fibonacciZone: { low: setup.fibonacciLow, high: setup.fibonacciHigh },
          retracementRatio: round(setup.retracementRatio, 4),
          touchesOrderBlock: setup.touchesOrderBlock,
          touchesFairValueGap: setup.touchesFairValueGap,
          confirmationWickRatio: round(setup.confirmationWickRatio, 4),
          positionManagement: "close_40_percent_at_tp1_close_40_percent_at_tp2_runner_20_percent",
          liquidationSynergy: liquidationBonus,
          liquidationBonus,
          grade: liquidationBonus ? "A++ Prime" : "A+",
          liquidationVolume180s: round(liquidationVolume180s, 2),
          takerDominance: round(directionalTakerDominance, 4),
          setupRecency: setup.orderBlock.startIndex
        }
      });
    });
    return selectSmcDirectionalCandidate(candidates, this.settings.mode, context.btcTrend);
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
      liquidationVolume180s: context.liquidationVolume180s,
      htf: context.htf,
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
    const liquidationVolume180s = trade.direction === "long"
      ? context.liquidationVolume180s?.short ?? liquidationVolume60s
      : context.liquidationVolume180s?.long ?? liquidationVolume60s;
    const liquidationBonus = liquidationVolume180s >= 20_000;
    const structuralGradeScore = evaluation.orderBlocks.some((block) => block.fvgOverlap) ? 10 : 5;
    const grade = liquidationBonus
      ? "A++ Prime"
      : structuralGradeScore === 10 ? "A+" : "A";
    const confidence = Math.min(
      99,
      Math.round(
        68 +
        structuralGradeScore +
        (setup.swept ? 6 : 0) +
        (setup.choch ? 6 : 0) +
        Math.min(8, trade.riskReward / 2) +
        (liquidationBonus ? 12 : 0)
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
        grade,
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
        liquidationSynergy: liquidationBonus,
        liquidationBonus,
        liquidationVolume180s: round(liquidationVolume180s, 2)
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
    const riskDistance = calculateAntiNoiseRiskDistance(
      Math.abs(entryPrice - band.middle),
      entryPrice,
      atr
    );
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
        atrMultiplier: 1.8,
        stopBufferPercent: 0.35,
        minimumStopPercent: 0.8,
        riskDistance: round(riskDistance, 8),
        riskBasis: "structural_distance_plus_anti_noise_buffer",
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
    const structuralDistance = direction === "long"
      ? entryPrice - signalCandle.low
      : signalCandle.high - entryPrice;
    const riskDistance = calculateAntiNoiseRiskDistance(
      structuralDistance,
      entryPrice,
      calculateAtr(candles, 14)
    );
    const sign = direction === "long" ? 1 : -1;
    const stopLoss = entryPrice - sign * riskDistance;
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
      atr: calculateAtr(candles, 14),
      rvol: calculateCurrentVolumeRatio(candles, 20),
      candleBodyRatio: calculateCandleBodyRatio(signalCandle),
      btcTrend: context.btcTrend,
      liquidationVolume60s,
      priceChangePercent: ((signalCandle.close - signalCandle.open) / signalCandle.open) * 100,
      metadata: {
        strategyLabel: strategyLabels.liquidation_reversal,
        rsi14: round(rsi, 3),
        wickRatio: round(wickRatio, 4),
        stopBufferPercent: 0.35,
        minimumStopPercent: 0.8,
        riskDistance: round(riskDistance, 8),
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
