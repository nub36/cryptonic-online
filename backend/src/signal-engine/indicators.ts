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
  if (candles.length < baselineCandles + 1) return 0;
  const current = candles.at(-1)!.volume;
  const baseline = candles.slice(-baselineCandles - 1, -1).map((candle) => candle.volume);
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

export function calculateEma(values: number[], period: 20): number {
  if (values.length === 0) return 0;
  const multiplier = 2 / (period + 1);
  let ema = values[0];
  for (let index = 1; index < values.length; index += 1) {
    ema = values[index] * multiplier + ema * (1 - multiplier);
  }
  return ema;
}
