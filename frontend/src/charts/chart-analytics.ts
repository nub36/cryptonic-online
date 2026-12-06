import type { Candle, TradingSignal } from "../types";

export interface IndicatorPoint {
  time: number;
  value: number;
}

export interface BollingerBands {
  upper: IndicatorPoint[];
  middle: IndicatorPoint[];
  lower: IndicatorPoint[];
}

export type MarketZoneKind = "bullish" | "bearish";
export type MarketZoneSource = "order_block" | "fvg" | "min_max" | "eq_pool";

export interface MarketZone {
  id: string;
  source: MarketZoneSource;
  kind: MarketZoneKind;
  label: string;
  startTime: number;
  endTime: number;
  low: number;
  high: number;
}

export interface FibonacciLevel {
  ratio: number;
  price: number;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function metadataRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

export function findSmcSignalZones(
  signal: Pick<TradingSignal, "id" | "metadata" | "type">,
  candles: readonly Candle[]
): MarketZone[] {
  const firstTime = candles[0]?.time ?? 0;
  const lastTime = candles.at(-1)?.time ?? firstTime;
  const kind: MarketZoneKind = signal.type === "dump" ? "bearish" : "bullish";
  const zones: MarketZone[] = [];
  const addZone = (
    value: unknown,
    source: "order_block" | "fvg",
    label: string
  ): void => {
    const zone = metadataRecord(value);
    const low = finiteNumber(zone?.low);
    const high = finiteNumber(zone?.high);
    const startTime = finiteNumber(zone?.startTime);
    if (!zone || low === undefined || high === undefined || startTime === undefined || high < low) return;
    zones.push({
      id: `signal-${signal.id}-${source}`,
      source,
      kind,
      label,
      startTime,
      endTime: lastTime,
      low,
      high
    });
  };
  addZone(signal.metadata.orderBlock, "order_block", kind === "bullish" ? "SIGNAL BULL OB" : "SIGNAL BEAR OB");
  addZone(signal.metadata.fairValueGap, "fvg", kind === "bullish" ? "SIGNAL BULL FVG" : "SIGNAL BEAR FVG");
  return zones;
}

const average = (values: readonly number[]): number =>
  values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

export function calculateEmaSeries(candles: readonly Candle[], period: number): IndicatorPoint[] {
  if (candles.length < period || period <= 0) return [];
  const multiplier = 2 / (period + 1);
  let ema = average(candles.slice(0, period).map((candle) => candle.close));
  const points: IndicatorPoint[] = [{ time: candles[period - 1].time, value: ema }];
  for (let index = period; index < candles.length; index += 1) {
    ema = candles[index].close * multiplier + ema * (1 - multiplier);
    points.push({ time: candles[index].time, value: ema });
  }
  return points;
}

export function calculateBollingerBands(
  candles: readonly Candle[],
  period = 20,
  multiplier = 2
): BollingerBands {
  const upper: IndicatorPoint[] = [];
  const middle: IndicatorPoint[] = [];
  const lower: IndicatorPoint[] = [];
  if (candles.length < period) return { upper, middle, lower };

  for (let index = period - 1; index < candles.length; index += 1) {
    const window = candles.slice(index - period + 1, index + 1).map((candle) => candle.close);
    const mean = average(window);
    const variance = average(window.map((value) => (value - mean) ** 2));
    const deviation = Math.sqrt(variance);
    const point = { time: candles[index].time };
    upper.push({ ...point, value: mean + multiplier * deviation });
    middle.push({ ...point, value: mean });
    lower.push({ ...point, value: mean - multiplier * deviation });
  }
  return { upper, middle, lower };
}

export function calculateRsiSeries(candles: readonly Candle[], period = 14): IndicatorPoint[] {
  if (candles.length <= period) return [];
  let averageGain = 0;
  let averageLoss = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = candles[index].close - candles[index - 1].close;
    averageGain += Math.max(change, 0);
    averageLoss += Math.max(-change, 0);
  }
  averageGain /= period;
  averageLoss /= period;

  const toRsi = (gain: number, loss: number): number => {
    if (gain === 0 && loss === 0) return 50;
    if (loss === 0) return 100;
    const relativeStrength = gain / loss;
    return 100 - 100 / (1 + relativeStrength);
  };

  const points: IndicatorPoint[] = [
    { time: candles[period].time, value: toRsi(averageGain, averageLoss) }
  ];
  for (let index = period + 1; index < candles.length; index += 1) {
    const change = candles[index].close - candles[index - 1].close;
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    points.push({ time: candles[index].time, value: toRsi(averageGain, averageLoss) });
  }
  return points;
}

function trueRanges(candles: readonly Candle[]): number[] {
  return candles.slice(1).map((candle, index) => {
    const previousClose = candles[index].close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose)
    );
  });
}

function resolveZoneEnd(
  candles: readonly Candle[],
  startIndex: number,
  kind: MarketZoneKind,
  low: number,
  high: number
): number {
  const lastTime = candles.at(-1)!.time;
  for (let index = Math.max(0, startIndex); index < candles.length; index += 1) {
    const candle = candles[index];
    const invalidated = kind === "bullish" ? candle.close < low : candle.close > high;
    const mitigated = kind === "bullish"
      ? candle.low <= high && candle.close >= high
      : candle.high >= low && candle.close <= low;
    if (invalidated || mitigated) return candle.time;
  }
  return lastTime;
}

export function findOrderBlocks(
  candles: readonly Candle[],
  lookback = 3,
  maxBlocks = 8
): MarketZone[] {
  if (candles.length < lookback + 5) return [];
  const blocksByCandle = new Map<number, MarketZone>();

  for (let endIndex = lookback + 1; endIndex < candles.length; endIndex += 1) {
    for (const movementLength of [2, 3]) {
      const movementStart = endIndex - movementLength + 1;
      if (movementStart < lookback) continue;
      const movement = candles.slice(movementStart, endIndex + 1);
      const movementPercent =
        movement[0].open > 0
          ? ((movement.at(-1)!.close - movement[0].open) / movement[0].open) * 100
          : 0;
      const bullishCandles = movement.filter((candle) => candle.close > candle.open).length;
      const bearishCandles = movement.filter((candle) => candle.close < candle.open).length;
      const requiredDirectionalCandles = Math.ceil(movement.length * 0.6);
      const bullishBreakout = movementPercent >= 0.35 &&
        bullishCandles >= requiredDirectionalCandles;
      const bearishBreakout = movementPercent <= -0.35 &&
        bearishCandles >= requiredDirectionalCandles;
      if (!bullishBreakout && !bearishBreakout) continue;

      for (
        let candidateIndex = movementStart - 1;
        candidateIndex >= Math.max(0, movementStart - 7);
        candidateIndex -= 1
      ) {
        const candidate = candles[candidateIndex];
        const candidateIsBearish = candidate.close < candidate.open;
        const candidateIsBullish = candidate.close > candidate.open;
        const isOpposite = bullishBreakout ? candidateIsBearish : candidateIsBullish;
        if (!isOpposite || blocksByCandle.has(candidateIndex)) continue;

        const kind: MarketZoneKind = bullishBreakout ? "bullish" : "bearish";
        const low = bullishBreakout ? candidate.low : Math.min(candidate.open, candidate.close);
        const high = bullishBreakout ? Math.max(candidate.open, candidate.close) : candidate.high;
        blocksByCandle.set(candidateIndex, {
          id: `ob-${candidate.time}-${kind}`,
          source: "order_block",
          kind,
          label: bullishBreakout ? "BULL OB" : "BEAR OB",
          startTime: candidate.time,
          endTime: resolveZoneEnd(candles, endIndex + 1, kind, low, high),
          low,
          high
        });
        break;
      }
      if (blocksByCandle.has(movementStart - 1)) break;
    }
  }

  return [...blocksByCandle.values()]
    .sort((left, right) => left.startTime - right.startTime)
    .slice(-maxBlocks);
}

export function findFairValueGaps(candles: readonly Candle[], maxZones = 10): MarketZone[] {
  if (candles.length < 3) return [];
  const zones: MarketZone[] = [];

  for (let index = 2; index < candles.length; index += 1) {
    const first = candles[index - 2];
    const third = candles[index];
    const bullishGap = third.low > first.high;
    const bearishGap = third.high < first.low;
    if (!bullishGap && !bearishGap) continue;

    const kind: MarketZoneKind = bullishGap ? "bullish" : "bearish";
    const low = bullishGap ? first.high : third.high;
    const high = bullishGap ? third.low : first.low;
    if ((high - low) / Math.max(low, Number.EPSILON) < 0.00015) continue;
    zones.push({
      id: `fvg-${first.time}-${third.time}-${kind}`,
      source: "fvg",
      kind,
      label: bullishGap ? "BULL FVG" : "BEAR FVG",
      startTime: first.time,
      endTime: resolveZoneEnd(candles, index + 1, kind, low, high),
      low,
      high
    });
  }

  return zones.slice(-maxZones);
}

function findLatestSwing(
  candles: readonly Candle[],
  side: "low" | "high",
  pivotBars = 4
): number {
  for (let index = candles.length - 1 - pivotBars; index >= pivotBars; index -= 1) {
    const window = candles.slice(index - pivotBars, index + pivotBars + 1);
    const value = candles[index][side];
    const isExtreme = side === "low"
      ? window.every((candle) => value <= candle.low)
      : window.every((candle) => value >= candle.high);
    if (isExtreme) return index;
  }
  return -1;
}

export function calculateFibonacciLevels(candles: readonly Candle[]): FibonacciLevel[] {
  if (candles.length < 10) return [];
  let lowIndex = findLatestSwing(candles, "low");
  let highIndex = findLatestSwing(candles, "high");
  if (lowIndex < 0 || highIndex < 0) {
    const windowSize = Math.min(80, candles.length);
    const start = candles.length - windowSize;
    lowIndex = start + candles.slice(start).reduce(
      (best, candle, index) => candle.low < candles[start + best].low ? index : best,
      0
    );
    highIndex = start + candles.slice(start).reduce(
      (best, candle, index) => candle.high > candles[start + best].high ? index : best,
      0
    );
  }

  const start = Math.min(lowIndex, highIndex);
  const end = Math.max(lowIndex, highIndex);
  const rangeCandles = candles.slice(start, end + 1);
  const swingLow = Math.min(...rangeCandles.map((candle) => candle.low));
  const swingHigh = Math.max(...rangeCandles.map((candle) => candle.high));
  const range = swingHigh - swingLow;
  if (range <= 0) return [];

  return [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((ratio) => ({
    ratio,
    price: swingLow + range * ratio
  }));
}
