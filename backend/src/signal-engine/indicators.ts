import type { Candle } from "../types.js";
import { average } from "../utils.js";

export function calculateAtr(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trueRanges: number[] = [];
  for (let index = 1; index < candles.length; index += 1) {
    const current = candles[index];
    const previousClose = candles[index - 1].close;
    trueRanges.push(
      Math.max(
        current.high - current.low,
        Math.abs(current.high - previousClose),
        Math.abs(current.low - previousClose)
      )
    );
  }
  return average(trueRanges.slice(-period));
}

export function calculatePriceChangePercent(candles: Candle[], lookback: number): number {
  if (candles.length < lookback + 1) return 0;
  const first = candles[candles.length - 1 - lookback].close;
  const last = candles[candles.length - 1].close;
  return first > 0 ? ((last - first) / first) * 100 : 0;
}

export function calculateVolumeRatio(candles: Candle[], recentCandles: number): number {
  const recentCount = Math.min(recentCandles, Math.max(1, Math.floor(candles.length / 2)));
  const baselineCount = Math.min(30, candles.length - recentCount);
  if (baselineCount < 5) return 0;
  const recent = candles.slice(-recentCount).map((candle) => candle.volume);
  const baseline = candles.slice(-recentCount - baselineCount, -recentCount).map((candle) => candle.volume);
  const baselineAverage = average(baseline);
  return baselineAverage > 0 ? average(recent) / baselineAverage : 0;
}

export function calculateCurrentVolumeRatio(candles: Candle[], baselineCandles = 30): number {
  return calculateVolumeRatioAt(candles, candles.length - 1, baselineCandles);
}

export function calculateVolumeRatioAt(
  candles: readonly Candle[],
  index: number,
  baselineCandles = 30
): number {
  if (index <= 0 || index >= candles.length) return 0;
  const current = candles[index].volume;
  const baseline = candles.slice(Math.max(0, index - baselineCandles), index).map((candle) => candle.volume);
  if (baseline.length < 5) return 0;
  const baselineAverage = average(baseline);
  return baselineAverage > 0 ? current / baselineAverage : 0;
}

export function calculateCandleBodyRatio(candle: Candle): number {
  const range = candle.high - candle.low;
  return range > 0 ? (Math.abs(candle.close - candle.open) / range) * 100 : 0;
}

export function hasNoCounterShadow(candle: Candle, direction: "pump" | "dump"): boolean {
  const range = candle.high - candle.low;
  if (range <= 0) return false;
  const counterShadow =
    direction === "pump"
      ? candle.high - Math.max(candle.open, candle.close)
      : Math.min(candle.open, candle.close) - candle.low;
  return counterShadow <= range * 0.001;
}

export function calculateEma(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const multiplier = 2 / (period + 1);
  let ema = values[0];
  for (let index = 1; index < values.length; index += 1) {
    ema = values[index] * multiplier + ema * (1 - multiplier);
  }
  return ema;
}

export interface BollingerSnapshot {
  upper: number;
  middle: number;
  lower: number;
  bandwidth: number;
}

export function calculateBollingerSnapshot(
  candles: readonly Candle[],
  index: number,
  period = 20,
  multiplier = 2
): BollingerSnapshot | undefined {
  if (index < period - 1 || period <= 1) return undefined;
  const values = candles.slice(index - period + 1, index + 1).map((candle) => candle.close);
  const middle = average(values);
  const variance = average(values.map((value) => (value - middle) ** 2));
  const deviation = Math.sqrt(variance);
  const upper = middle + multiplier * deviation;
  const lower = middle - multiplier * deviation;
  return {
    upper,
    middle,
    lower,
    bandwidth: middle > 0 ? (upper - lower) / middle : 0
  };
}

export function calculateRsi(candles: readonly Candle[], period = 14): number | undefined {
  if (candles.length <= period) return undefined;
  let averageGain = 0;
  let averageLoss = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = candles[index].close - candles[index - 1].close;
    averageGain += Math.max(change, 0);
    averageLoss += Math.max(-change, 0);
  }
  averageGain /= period;
  averageLoss /= period;
  for (let index = period + 1; index < candles.length; index += 1) {
    const change = candles[index].close - candles[index - 1].close;
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }
  if (averageGain === 0 && averageLoss === 0) return 50;
  if (averageLoss === 0) return 100;
  return 100 - 100 / (1 + averageGain / averageLoss);
}

export function calculateWickRatio(
  candle: Candle,
  direction: "pump" | "dump"
): number {
  const range = candle.high - candle.low;
  if (range <= 0) return 0;
  const wick = direction === "pump"
    ? Math.min(candle.open, candle.close) - candle.low
    : candle.high - Math.max(candle.open, candle.close);
  return Math.max(0, wick) / range;
}
