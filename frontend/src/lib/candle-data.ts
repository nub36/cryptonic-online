import type { Candle } from "../types";

export type PriceScaleFormat = {
  precision: number;
  minMove: number;
};

export function sanitizeCandles(candles: Candle[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const candle of candles) {
    const values = [candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume];
    if (
      candle.time <= 0 ||
      values.some((value) => !Number.isFinite(value)) ||
      candle.open <= 0 ||
      candle.high <= 0 ||
      candle.low <= 0 ||
      candle.close <= 0 ||
      candle.volume < 0
    ) {
      continue;
    }
    byTime.set(candle.time, candle);
  }
  return [...byTime.values()].sort((left, right) => left.time - right.time);
}

export function getPriceScaleFormat(candles: Candle[]): PriceScaleFormat {
  const minPrice = candles.length > 0 ? Math.min(...candles.map((candle) => candle.close)) : 1;
  const precision = minPrice < 0.0001 ? 8 : minPrice < 0.01 ? 6 : minPrice < 1 ? 4 : 2;
  return {
    precision,
    minMove: 1 / 10 ** precision
  };
}
