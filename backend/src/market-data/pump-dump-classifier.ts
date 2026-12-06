import { randomUUID } from "node:crypto";
import type {
  ExchangeName,
  MarketEvent,
  MarketEventType
} from "../types.js";

export interface PumpDumpEvaluationInput {
  exchange: ExchangeName;
  symbol: string;
  priceStart: number;
  priceNow: number;
  priceHighWindow: number;
  priceLowWindow: number;
  atr14: number;
  quoteVolumeWindowUsdt: number;
  quoteVolumeBaselineUsdt: number;
  buyRatio?: number;
  preReturn1h: number;
  liquidationLong180sUsdt: number;
  liquidationShort180sUsdt: number;
  btcRelativeStrength: boolean;
  rangeBreakout?: boolean;
  lastAlertAt?: number;
  lastAlertPrice?: number;
  now?: number;
}

export interface PumpDumpEvaluation {
  event?: MarketEvent;
  eventType?: MarketEventType;
  suppressed: boolean;
  ret: number;
  threshold: number;
  rvol: number;
  score: number;
  antiWick: boolean;
  dominance: number;
  hasLiquidation: boolean;
}

const MIN_PRICE_MOVE = 0.03;
const MIN_RVOL = 2.8;
const MIN_QUOTE_VOLUME_USDT = 50_000;
const LIQUIDATION_FUEL_USDT = 20_000;
const ALERT_COOLDOWN_MS = 240_000;
const EARLY_REPEAT_MOVE = 0.03;

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

const round = (value: number, digits = 4): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function fallbackBuyRatio(input: PumpDumpEvaluationInput): number {
  const range = input.priceHighWindow - input.priceLowWindow;
  return range > 0 ? clamp((input.priceNow - input.priceLowWindow) / range, 0, 1) : 0.5;
}

function resolveEventType(
  direction: "up" | "down",
  preReturn1h: number,
  liquidationLong180sUsdt: number,
  liquidationShort180sUsdt: number
): MarketEventType {
  if (direction === "up" && preReturn1h <= -0.12) return "BOUNCE";
  if (direction === "down" && preReturn1h >= 0.2) return "PULLBACK";
  if (direction === "up" && liquidationShort180sUsdt >= LIQUIDATION_FUEL_USDT) {
    return "SQUEEZE_PUMP";
  }
  if (direction === "down" && liquidationLong180sUsdt >= LIQUIDATION_FUEL_USDT) {
    return "CASCADE_DUMP";
  }
  return direction === "up" ? "PUMP" : "DUMP";
}

function eventNote(eventType: MarketEventType): string {
  switch (eventType) {
    case "PUMP":
      return "Органический рост";
    case "DUMP":
      return "Агрессивный сброс";
    case "BOUNCE":
      return "Отскок после пролива";
    case "PULLBACK":
      return "Откат к тренду";
    case "SQUEEZE_PUMP":
      return "Шорт-сжатие";
    case "CASCADE_DUMP":
      return "Каскад лонг-ликвидаций";
  }
}

export function evaluate(input: PumpDumpEvaluationInput): PumpDumpEvaluation {
  const now = input.now ?? Date.now();
  const ret = input.priceStart > 0 ? (input.priceNow - input.priceStart) / input.priceStart : 0;
  const threshold = Math.max(MIN_PRICE_MOVE, 2.2 * (input.atr14 / Math.max(input.priceStart, Number.EPSILON)));
  const rvol = input.quoteVolumeBaselineUsdt > 0
    ? input.quoteVolumeWindowUsdt / input.quoteVolumeBaselineUsdt
    : 0;
  const range = input.priceHighWindow - input.priceLowWindow;
  const buyRatio = clamp(input.buyRatio ?? fallbackBuyRatio(input), 0, 1);
  const direction: "up" | "down" | "none" =
    ret >= threshold ? "up" : ret <= -threshold ? "down" : "none";
  const antiWick = range > 0 && (
    direction === "up"
      ? (input.priceHighWindow - input.priceNow) / range <= 0.3
      : (input.priceNow - input.priceLowWindow) / range <= 0.3
  );
  const dominance = direction === "up" ? buyRatio : 1 - buyRatio;
  const relevantLiquidation = direction === "up"
    ? input.liquidationShort180sUsdt
    : input.liquidationLong180sUsdt;
  const hasLiquidation = relevantLiquidation >= LIQUIDATION_FUEL_USDT;
  const score = direction === "none"
    ? 0
    : clamp(
        (Math.abs(ret) / 0.08) * 30 +
        Math.min(rvol / 8, 1) * 25 +
        ((dominance - 0.5) / 0.5) * 25 +
        (hasLiquidation ? 10 : 0) +
        (input.btcRelativeStrength ? 10 : 0),
        0,
        100
      );

  const baseEvaluation = {
    suppressed: false,
    ret,
    threshold,
    rvol,
    score: round(score, 2),
    antiWick,
    dominance: round(dominance, 4),
    hasLiquidation
  } satisfies Omit<PumpDumpEvaluation, "event" | "eventType">;

  if (
    direction === "none" ||
    !antiWick ||
    dominance < 0.62 ||
    rvol < MIN_RVOL ||
    input.quoteVolumeWindowUsdt < MIN_QUOTE_VOLUME_USDT
  ) {
    return baseEvaluation;
  }

  if (
    input.lastAlertAt !== undefined &&
    input.lastAlertPrice !== undefined &&
    now - input.lastAlertAt < ALERT_COOLDOWN_MS
  ) {
    const moveFromLastAlert = input.lastAlertPrice > 0
      ? Math.abs((input.priceNow - input.lastAlertPrice) / input.lastAlertPrice)
      : 0;
    if (moveFromLastAlert < EARLY_REPEAT_MOVE) {
      return { ...baseEvaluation, suppressed: true };
    }
  }

  const eventType = resolveEventType(
    direction,
    input.preReturn1h,
    input.liquidationLong180sUsdt,
    input.liquidationShort180sUsdt
  );
  const event: MarketEvent = {
    id: randomUUID(),
    createdAt: now,
    exchange: input.exchange,
    symbol: input.symbol,
    eventType,
    price: round(input.priceNow, 8),
    returnPercent: round(ret * 100, 4),
    preReturn1hPercent: round(input.preReturn1h * 100, 4),
    thresholdPercent: round(threshold * 100, 4),
    rvol: round(rvol, 4),
    quoteVolumeWindowUsdt: round(input.quoteVolumeWindowUsdt, 2),
    buyRatio: round(buyRatio, 4),
    dominance: round(dominance, 4),
    score: round(score, 2),
    hasLiquidation,
    btcRelativeStrength: input.btcRelativeStrength,
    note: eventNote(eventType)
  };

  return { ...baseEvaluation, event, eventType };
}

interface AlertMemory {
  at: number;
  price: number;
}

export class PumpDumpClassifier {
  private readonly alerts = new Map<string, AlertMemory>();

  evaluate(input: PumpDumpEvaluationInput): PumpDumpEvaluation {
    const key = `${input.exchange}:${input.symbol}`;
    const previous = this.alerts.get(key);
    const result = evaluate({
      ...input,
      lastAlertAt: previous?.at,
      lastAlertPrice: previous?.price
    });
    if (result.event) {
      this.alerts.set(key, { at: result.event.createdAt, price: result.event.price });
    }
    return result;
  }
}
