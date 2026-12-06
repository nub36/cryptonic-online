import type { SignalStatus, TradingSignal } from "../types";

export interface MinMaxZoneDetails {
  kind: "MIN" | "MAX";
  price: number;
  low: number;
  high: number;
  bufferLow: number;
  bufferHigh: number;
  source: "swing" | "previous_day";
  startTime: number;
  endTime: number;
}

export interface MinMaxPoolDetails {
  kind: "EQH" | "EQL";
  price: number;
  startTime: number;
  endTime: number;
  swept: boolean;
}

export interface MinMaxOrderBlockDetails {
  kind: "bullish" | "bearish";
  low: number;
  high: number;
  startTime: number;
  endTime: number;
  grade: "A" | "A+" | "A++ Prime";
}

export interface MinMaxTradeDetails {
  direction: "long" | "short";
  entryPrice: number;
  stopLoss: number;
  breakevenStop: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskReward: number;
}

export interface MinMaxSignalDetails {
  fsmState: string;
  grade: string;
  zone?: MinMaxZoneDetails;
  pools: MinMaxPoolDetails[];
  orderBlocks: MinMaxOrderBlockDetails[];
  trade?: MinMaxTradeDetails;
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function parseZone(value: unknown): MinMaxZoneDetails | undefined {
  const zone = objectValue(value);
  const kind = stringValue(zone.kind);
  if (kind !== "MIN" && kind !== "MAX") return undefined;
  const price = numberValue(zone.price);
  return {
    kind,
    price,
    low: numberValue(zone.low, price),
    high: numberValue(zone.high, price),
    bufferLow: numberValue(zone.bufferLow, numberValue(zone.low, price)),
    bufferHigh: numberValue(zone.bufferHigh, numberValue(zone.high, price)),
    source: stringValue(zone.source) === "previous_day" ? "previous_day" : "swing",
    startTime: numberValue(zone.startTime),
    endTime: numberValue(zone.endTime)
  };
}

function parsePools(value: unknown): MinMaxPoolDetails[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const pool = objectValue(item);
    const kind = stringValue(pool.kind);
    if (kind !== "EQH" && kind !== "EQL") return [];
    return [{
      kind,
      price: numberValue(pool.price),
      startTime: numberValue(pool.startTime),
      endTime: numberValue(pool.endTime),
      swept: pool.swept === true
    }];
  });
}

function parseOrderBlocks(value: unknown): MinMaxOrderBlockDetails[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const block = objectValue(item);
    const kind = stringValue(block.kind);
    if (kind !== "bullish" && kind !== "bearish") return [];
    const grade = stringValue(block.grade);
    return [{
      kind,
      low: numberValue(block.low),
      high: numberValue(block.high),
      startTime: numberValue(block.startTime),
      endTime: numberValue(block.endTime),
      grade: grade === "A++ Prime" || grade === "A+" ? grade : "A"
    }];
  });
}

function parseTrade(value: unknown, signal: TradingSignal): MinMaxTradeDetails | undefined {
  const trade = objectValue(value);
  const direction = stringValue(trade.direction);
  if (direction !== "long" && direction !== "short") return undefined;
  return {
    direction,
    entryPrice: numberValue(trade.entryPrice, signal.entryPrice),
    stopLoss: numberValue(trade.stopLoss, signal.stopLoss),
    breakevenStop: numberValue(trade.breakevenStop, signal.entryPrice),
    tp1: numberValue(trade.tp1, signal.tp1),
    tp2: numberValue(trade.tp2, signal.tp2),
    tp3: numberValue(trade.tp3, signal.tp3),
    riskReward: numberValue(trade.riskReward)
  };
}

export function readMinMaxSignalDetails(signal: TradingSignal): MinMaxSignalDetails {
  const metadata = objectValue(signal.metadata);
  return {
    fsmState: stringValue(metadata.fsmState, "SETUP"),
    grade: stringValue(metadata.grade, "A"),
    zone: parseZone(metadata.zone),
    pools: parsePools(metadata.equalLiquidity),
    orderBlocks: parseOrderBlocks(metadata.orderBlocks),
    trade: parseTrade(metadata.tradePlan, signal)
  };
}

export function minMaxStateLabel(status: SignalStatus, fsmState: string): string {
  if (status === "breakeven_protected") return "BREAKEVEN";
  if (fsmState.includes("PRE_ALERT")) return "PRE_ALERT";
  if (fsmState.includes("FILTERED")) return "FILTERED";
  if (fsmState.includes("SETUP")) return "SETUP";
  return fsmState || "IDLE";
}

export function calculatePositionSize(input: {
  deposit: number;
  riskPercent: number;
  entryPrice: number;
  stopLoss: number;
}): { riskAmount: number; quantity: number; positionValue: number; leverage: number } {
  const deposit = Math.max(0, input.deposit);
  const riskPercent = Math.max(0, input.riskPercent);
  const riskAmount = deposit * riskPercent / 100;
  const riskPerCoin = Math.abs(input.entryPrice - input.stopLoss);
  const quantity = riskPerCoin > 0 ? riskAmount / riskPerCoin : 0;
  const positionValue = quantity * Math.abs(input.entryPrice);
  return {
    riskAmount,
    quantity,
    positionValue,
    leverage: deposit > 0 ? Math.max(1, positionValue / deposit) : 0
  };
}
