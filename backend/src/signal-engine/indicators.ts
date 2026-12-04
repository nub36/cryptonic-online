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
