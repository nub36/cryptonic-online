import type { Candle, HtfTrendContext } from "../types.js";
import { calculateAtr, calculateCurrentVolumeRatio } from "./indicators.js";

export type MinMaxZoneKind = "MIN" | "MAX";
export type MinMaxFsmState =
  | "IDLE"
  | "PRE_ALERT_MIN"
  | "PRE_ALERT_MAX"
  | "SETUP_REVERSAL"
  | "SETUP_BREAKOUT"
  | "FILTERED_SKIP";
export type MinMaxGrade = "A" | "A+" | "A++ Prime";

export interface MinMaxZone {
  kind: MinMaxZoneKind;
  price: number;
  low: number;
  high: number;
  bufferLow: number;
  bufferHigh: number;
  source: "swing" | "previous_day";
  startTime: number;
  endTime: number;
}

export interface EqualLiquidityPool {
  kind: "EQH" | "EQL";
  price: number;
  tolerance: number;
  startTime: number;
  endTime: number;
  swept: boolean;
}

export interface MinMaxOrderBlock {
  kind: "bullish" | "bearish";
  low: number;
  high: number;
  startTime: number;
  endTime: number;
  fvgOverlap: boolean;
  grade: MinMaxGrade;
}

export interface MinMaxFairValueGap {
  kind: "bullish" | "bearish";
  low: number;
  high: number;
  startTime: number;
  endTime: number;
}

export interface MinMaxTradePlan {
  direction: "long" | "short";
  entryPrice: number;
  stopLoss: number;
  breakevenStop: number;
  tp1: number;
  tp2: number;
  tp3: number;
  riskReward: number;
  bufferDelta: number;
  beOffsetDelta: number;
  targetAllocation: {
    tp1: number;
    tp2: number;
    tp3: number;
  };
}

export interface MinMaxEvaluation {
  state: MinMaxFsmState;
  reason: string;
  zone?: MinMaxZone;
  previousDay?: { high: number; low: number };
  equalLiquidity: EqualLiquidityPool[];
  orderBlocks: MinMaxOrderBlock[];
  fairValueGaps: MinMaxFairValueGap[];
  trade?: MinMaxTradePlan;
  setup?: {
    kind: MinMaxZoneKind;
    mode: "reversal" | "breakout";
    grade: MinMaxGrade;
    swept: boolean;
    choch: boolean;
    liquidationVolume60s: number;
  };
}

export interface MinMaxAnalysisInput {
  rangeCandles: readonly Candle[];
  executionCandles: readonly Candle[];
  liquidationVolume60s?: { long: number; short: number };
  liquidationVolume180s?: { long: number; short: number };
  pointsDelta?: number;
  consecutiveStops?: number;
  htf?: HtfTrendContext;
}

const round = (value: number, digits = 8): number => Number(value.toFixed(digits));

function candleTimestamp(candle: Candle): number {
  return candle.time > 10_000_000_000 ? candle.time : candle.time * 1_000;
}

function isBullish(candle: Candle): boolean {
  return candle.close > candle.open;
}

function isBearish(candle: Candle): boolean {
  return candle.close < candle.open;
}

function findPreviousDayLevels(candles: readonly Candle[]): { high: number; low: number } | undefined {
  if (candles.length === 0) return undefined;
  const latestDay = new Date(candleTimestamp(candles.at(-1)!)).toISOString().slice(0, 10);
  const previous = candles.filter(
    (candle) => new Date(candleTimestamp(candle)).toISOString().slice(0, 10) < latestDay
  );
  if (previous.length === 0) return undefined;
  return {
    high: Math.max(...previous.map((candle) => candle.high)),
    low: Math.min(...previous.map((candle) => candle.low))
  };
}

function findPivotIndices(
  candles: readonly Candle[],
  side: "high" | "low",
  pivotBars = 2
): number[] {
  const pivots: number[] = [];
  for (let index = pivotBars; index < candles.length - pivotBars; index += 1) {
    const window = candles.slice(index - pivotBars, index + pivotBars + 1);
    const value = candles[index][side];
    const isPivot = side === "high"
      ? window.every((candle) => value >= candle.high)
      : window.every((candle) => value <= candle.low);
    if (isPivot) pivots.push(index);
  }
  return pivots;
}

function detectPoolSweep(
  candles: readonly Candle[],
  pool: Pick<EqualLiquidityPool, "kind" | "price" | "tolerance" | "endTime">
): boolean {
  return candles.some((candle) => {
    if (candleTimestamp(candle) <= pool.endTime) return false;
    return pool.kind === "EQH"
      ? candle.high > pool.price + pool.tolerance && candle.close < pool.price
      : candle.low < pool.price - pool.tolerance && candle.close > pool.price;
  });
}

function findEqualLiquidityPools(
  candles: readonly Candle[],
  bufferDelta: number
): EqualLiquidityPool[] {
  const pools: EqualLiquidityPool[] = [];
  const tolerance = Math.max(bufferDelta * 0.35, calculateAtr([...candles], 14) * 0.12);
  for (const side of ["high", "low"] as const) {
    const pivots = findPivotIndices(candles, side).slice(-6);
    for (let index = 0; index < pivots.length - 1; index += 1) {
      const firstIndex = pivots[index];
      const secondIndex = pivots[index + 1];
      const first = candles[firstIndex];
      const second = candles[secondIndex];
      const price = side === "high" ? first.high : first.low;
      const secondPrice = side === "high" ? second.high : second.low;
      if (Math.abs(price - secondPrice) > tolerance) continue;
      const pool: EqualLiquidityPool = {
        kind: side === "high" ? "EQH" : "EQL",
        price: round((price + secondPrice) / 2),
        tolerance: round(tolerance),
        startTime: candleTimestamp(first),
        endTime: candleTimestamp(second),
        swept: false
      };
      pool.swept = detectPoolSweep(candles.slice(secondIndex + 1), pool);
      pools.push(pool);
    }
  }
  return pools.slice(-4);
}

function findFairValueGaps(candles: readonly Candle[]): MinMaxFairValueGap[] {
  const gaps: MinMaxFairValueGap[] = [];
  for (let index = 2; index < candles.length; index += 1) {
    const first = candles[index - 2];
    const third = candles[index];
    const bullish = third.low > first.high;
    const bearish = third.high < first.low;
    if (!bullish && !bearish) continue;
    const low = bullish ? first.high : third.high;
    const high = bullish ? third.low : first.low;
    if (high - low <= Math.max(Math.abs(low) * 0.00015, Number.EPSILON)) continue;
    gaps.push({
      kind: bullish ? "bullish" : "bearish",
      low: round(low),
      high: round(high),
      startTime: candleTimestamp(first),
      endTime: candleTimestamp(third)
    });
  }
  return gaps.slice(-10);
}

function findOrderBlocks(candles: readonly Candle[], gaps: readonly MinMaxFairValueGap[]): MinMaxOrderBlock[] {
  const blocks: MinMaxOrderBlock[] = [];
  for (let endIndex = 3; endIndex < candles.length; endIndex += 1) {
    for (const movementLength of [2, 3]) {
      const startIndex = endIndex - movementLength + 1;
      if (startIndex < 1) continue;
      const movement = candles.slice(startIndex, endIndex + 1);
      const move = movement.at(-1)!.close - movement[0].open;
      const directional = move > 0
        ? movement.filter(isBullish).length >= Math.ceil(movement.length * 0.6)
        : movement.filter(isBearish).length >= Math.ceil(movement.length * 0.6);
      if (!directional || Math.abs(move) < Math.abs(movement[0].open) * 0.0025) continue;
      const candidate = candles[startIndex - 1];
      const opposite = move > 0 ? isBearish(candidate) : isBullish(candidate);
      if (!opposite) continue;
      const kind: MinMaxOrderBlock["kind"] = move > 0 ? "bullish" : "bearish";
      const low = kind === "bullish" ? candidate.low : Math.min(candidate.open, candidate.close);
      const high = kind === "bullish" ? Math.max(candidate.open, candidate.close) : candidate.high;
      const fvgOverlap = gaps.some(
        (gap) => gap.kind === kind && gap.low <= high && gap.high >= low
      );
      blocks.push({
        kind,
        low: round(low),
        high: round(high),
        startTime: candleTimestamp(candidate),
        endTime: candleTimestamp(candles.at(-1)!),
        fvgOverlap,
        grade: fvgOverlap ? "A+" : "A"
      });
      break;
    }
  }
  return blocks.slice(-8);
}

function detectZoneSweep(
  candles: readonly Candle[],
  zone: MinMaxZone
): { swept: boolean; extreme: number } {
  let swept = false;
  let extreme = zone.price;
  for (const candle of candles) {
    if (zone.kind === "MIN") {
      if (candle.low < zone.low) {
        swept = true;
        extreme = Math.min(extreme, candle.low);
      }
    } else if (candle.high > zone.high) {
      swept = true;
      extreme = Math.max(extreme, candle.high);
    }
  }
  return { swept, extreme };
}

export function detectLiquiditySweep(
  candles: readonly Candle[],
  zone: Pick<MinMaxZone, "kind" | "price" | "low" | "high">
): boolean {
  return candles.some((candle) =>
    zone.kind === "MIN"
      ? candle.low < zone.low && candle.close > zone.price
      : candle.high > zone.high && candle.close < zone.price
  );
}

export function detectChangeOfCharacter(
  candles: readonly Candle[],
  direction: "bullish" | "bearish",
  lookback = 20
): boolean {
  if (candles.length < 4) return false;
  const window = candles.slice(-Math.min(lookback, candles.length));
  const confirmation = window.at(-1)!;
  const previous = window.at(-2)!;
  const structure = window.slice(0, -1);
  const structureHigh = Math.max(...structure.map((candle) => candle.high));
  const structureLow = Math.min(...structure.map((candle) => candle.low));
  return direction === "bullish"
    ? previous.close <= structureHigh && confirmation.close > structureHigh
    : previous.close >= structureLow && confirmation.close < structureLow;
}

function makeZone(
  kind: MinMaxZoneKind,
  price: number,
  bufferDelta: number,
  candles: readonly Candle[],
  source: MinMaxZone["source"] = "swing"
): MinMaxZone {
  const first = candles[0];
  const last = candles.at(-1)!;
  return {
    kind,
    price: round(price),
    low: round(price - bufferDelta),
    high: round(price + bufferDelta),
    bufferLow: round(price - bufferDelta),
    bufferHigh: round(price + bufferDelta),
    source,
    startTime: candleTimestamp(first),
    endTime: candleTimestamp(last)
  };
}

function chooseZone(
  candles: readonly Candle[],
  minZone: MinMaxZone,
  maxZone: MinMaxZone
): MinMaxZone {
  const price = candles.at(-1)!.close;
  if (price <= minZone.bufferHigh) return minZone;
  if (price >= maxZone.bufferLow) return maxZone;
  return Math.abs(price - minZone.price) <= Math.abs(price - maxZone.price) ? minZone : maxZone;
}

function supportingBlock(
  blocks: readonly MinMaxOrderBlock[],
  direction: "long" | "short",
  entry: number,
  bufferDelta: number
): MinMaxOrderBlock | undefined {
  return blocks
    .filter((block) => block.kind === (direction === "long" ? "bullish" : "bearish"))
    .filter((block) => Math.abs((block.low + block.high) / 2 - entry) <= Math.max(bufferDelta * 3, Math.abs(entry) * 0.01))
    .sort((left, right) =>
      direction === "long"
        ? left.low - right.low
        : right.high - left.high
    )[0];
}

function hasOpposingObstacle(
  blocks: readonly MinMaxOrderBlock[],
  direction: "long" | "short",
  entry: number,
  target: number
): boolean {
  return blocks.some((block) =>
    direction === "long"
      ? block.kind === "bearish" && block.high > entry && block.low < target
      : block.kind === "bullish" && block.low < entry && block.high > target
  );
}

function buildTradePlan(
  evaluation: Omit<MinMaxEvaluation, "trade">,
  setup: NonNullable<MinMaxEvaluation["setup"]>,
  input: MinMaxAnalysisInput
): MinMaxTradePlan | undefined {
  const zone = evaluation.zone;
  if (!zone) return undefined;
  const candles = input.executionCandles;
  const entryPrice = candles.at(-1)!.close;
  const direction: "long" | "short" =
    setup.mode === "reversal"
      ? setup.kind === "MIN" ? "long" : "short"
      : setup.kind === "MAX" ? "long" : "short";
  const atr = calculateAtr([...input.rangeCandles], 14);
  const pointsDelta = input.pointsDelta ?? Math.max(Math.abs(entryPrice) * 0.0005, 0);
  const bufferDelta = Math.max(pointsDelta, atr * 0.25);
  const supporting = supportingBlock(evaluation.orderBlocks, direction, entryPrice, bufferDelta);
  if (!supporting) return undefined;
  const confirmedByFvg = supporting.fvgOverlap;
  const confirmedByPool = evaluation.equalLiquidity.some((pool) =>
    pool.price >= supporting.low - bufferDelta && pool.price <= supporting.high + bufferDelta
  );
  if (!confirmedByFvg && !confirmedByPool) return undefined;
  const beOffsetDelta = Math.max(pointsDelta * 0.1, atr * 0.05);
  const sign = direction === "long" ? 1 : -1;
  const sweep = detectZoneSweep(candles, zone);
  const stopBoundary = direction === "long"
    ? Math.min(sweep.extreme, supporting.low)
    : Math.max(sweep.extreme, supporting.high);
  const riskDistance = Math.max(
    Math.abs(entryPrice - stopBoundary) + Math.abs(entryPrice) * 0.0035,
    Math.abs(atr) * 1.8,
    Math.abs(entryPrice) * 0.008
  );
  const stopLoss = entryPrice - sign * riskDistance;
  const midpoint = (evaluation.zone!.price + (setup.kind === "MIN" ? evaluation.zone!.price + bufferDelta : evaluation.zone!.price - bufferDelta)) / 2;
  const tp1 = setup.mode === "breakout"
    ? entryPrice + sign * riskDistance * 1.5
    : direction === "long"
      ? Math.max(midpoint, entryPrice + sign * riskDistance * 1.2)
      : Math.min(midpoint, entryPrice + sign * riskDistance * 1.2);
  const oppositeTarget = direction === "long"
    ? evaluation.orderBlocks.filter((block) => block.kind === "bearish" && block.low > entryPrice).map((block) => block.low)
    : evaluation.orderBlocks.filter((block) => block.kind === "bullish" && block.high < entryPrice).map((block) => block.high);
  const tp2 = oppositeTarget.length > 0
    ? direction === "long" ? Math.min(...oppositeTarget) : Math.max(...oppositeTarget)
    : entryPrice + sign * riskDistance * 2.5;
  const tp3 = entryPrice + sign * Math.max(riskDistance * 3.5, Math.abs(tp2 - entryPrice) * 1.5);
  const riskReward = Math.abs(tp2 - entryPrice) / riskDistance;
  return {
    direction,
    entryPrice: round(entryPrice),
    stopLoss: round(stopLoss),
    breakevenStop: round(entryPrice + sign * beOffsetDelta),
    tp1: round(tp1),
    tp2: round(tp2),
    tp3: round(tp3),
    riskReward: round(riskReward, 4),
    bufferDelta: round(bufferDelta),
    beOffsetDelta: round(beOffsetDelta),
    targetAllocation: { tp1: 40, tp2: 40, tp3: 20 }
  };
}

export function shouldProtectBreakeven(
  input: {
    direction: "long" | "short";
    entryPrice: number;
    stopLoss: number;
    tp1: number;
    currentPrice: number;
  }
): boolean {
  const risk = Math.abs(input.entryPrice - input.stopLoss);
  const favorable = input.direction === "long"
    ? input.currentPrice - input.entryPrice
    : input.entryPrice - input.currentPrice;
  const rMultiple = risk > 0 ? favorable / risk : 0;
  return rMultiple >= 1 ||
    (input.direction === "long"
      ? input.currentPrice >= input.tp1
      : input.currentPrice <= input.tp1);
}

export function analyzeMinMaxLiquidityOb(input: MinMaxAnalysisInput): MinMaxEvaluation {
  const range = input.rangeCandles;
  const execution = input.executionCandles;
  const empty: EqualLiquidityPool[] = [];
  const noBlocks: MinMaxOrderBlock[] = [];
  const noGaps: MinMaxFairValueGap[] = [];
  if (range.length < 20 || execution.length < 4) {
    return {
      state: "IDLE",
      reason: "Недостаточно свечей для MIN/MAX-диапазона",
      equalLiquidity: empty,
      orderBlocks: noBlocks,
      fairValueGaps: noGaps
    };
  }

  const last = execution.at(-1)!;
  const atr = calculateAtr([...range], 14);
  const pointsDelta = input.pointsDelta ?? Math.max(Math.abs(last.close) * 0.0005, 0);
  const bufferDelta = Math.max(pointsDelta, atr * 0.25);
  const swingCandles = range.slice(-48);
  const minPrice = Math.min(...swingCandles.map((candle) => candle.low));
  const maxPrice = Math.max(...swingCandles.map((candle) => candle.high));
  const minZone = makeZone("MIN", minPrice, bufferDelta, swingCandles);
  const maxZone = makeZone("MAX", maxPrice, bufferDelta, swingCandles);
  const previousDay = findPreviousDayLevels(range);
  const equalLiquidity = findEqualLiquidityPools(range, bufferDelta);
  const gaps = findFairValueGaps(range);
  const orderBlocks = findOrderBlocks(range, gaps);
  const zone = chooseZone(execution, minZone, maxZone);
  const sweep = detectZoneSweep(execution, zone);
  const sweepConfirmed = detectLiquiditySweep(execution, zone);
  const inBuffer = last.high >= zone.bufferLow && last.low <= zone.bufferHigh;
  const choch = detectChangeOfCharacter(
    execution,
    zone.kind === "MIN" ? "bullish" : "bearish"
  );
  const breakout = zone.kind === "MIN"
    ? last.close < zone.bufferLow
    : last.close > zone.bufferHigh;

  if (!inBuffer && !breakout) {
    return {
      state: "IDLE",
      reason: "Цена вне MIN/MAX-буфера",
      zone,
      previousDay,
      equalLiquidity,
      orderBlocks,
      fairValueGaps: gaps
    };
  }

  const setupMode: "reversal" | "breakout" = breakout ? "breakout" : "reversal";
  const direction: "long" | "short" =
    setupMode === "reversal"
      ? zone.kind === "MIN" ? "long" : "short"
      : zone.kind === "MAX" ? "long" : "short";
  const liquidationVolume60s = zone.kind === "MIN"
    ? input.liquidationVolume60s?.short ?? 0
    : input.liquidationVolume60s?.long ?? 0;
  const hasSetup = breakout || (sweepConfirmed && choch);
  const state: MinMaxFsmState = hasSetup
    ? setupMode === "breakout" ? "SETUP_BREAKOUT" : "SETUP_REVERSAL"
    : zone.kind === "MIN" ? "PRE_ALERT_MIN" : "PRE_ALERT_MAX";
  const grade: MinMaxGrade =
    liquidationVolume60s >= 20_000
      ? "A++ Prime"
      : orderBlocks.some((block) => block.fvgOverlap)
        ? "A+"
        : "A";

  const evaluation: Omit<MinMaxEvaluation, "trade"> = {
    state,
    reason: hasSetup
      ? setupMode === "breakout" ? "Подтверждён пробой MIN/MAX-зоны" : "Свип ликвидности подтверждён CHOCH"
      : "Цена вошла в буфер, ожидается свип и CHOCH",
    zone,
    previousDay,
    equalLiquidity,
    orderBlocks,
    fairValueGaps: gaps,
    setup: {
      kind: zone.kind,
      mode: setupMode,
      grade,
      swept: sweepConfirmed,
      choch,
      liquidationVolume60s
    }
  };

  const htf = input.htf;
  const htfCompatible = Boolean(
    htf &&
    Number.isFinite(htf.price) &&
    Number.isFinite(htf.ema200) &&
    (direction === "long" ? htf.price > htf.ema200 : htf.price < htf.ema200)
  );
  if (!htfCompatible) {
    return {
      ...evaluation,
      state: "FILTERED_SKIP",
      reason: "Counter-trend 1H EMA200",
      trade: undefined
    };
  }
  if (!hasSetup) return evaluation;
  const rvol = calculateCurrentVolumeRatio([...input.executionCandles], 20);
  if (rvol < 2.2) {
    return {
      ...evaluation,
      state: "FILTERED_SKIP",
      reason: "RVOL ниже 2.2",
      trade: undefined
    };
  }
  const opposingLiquidity = direction === "long"
    ? input.liquidationVolume180s?.short ?? input.liquidationVolume60s?.short ?? 0
    : input.liquidationVolume180s?.long ?? input.liquidationVolume60s?.long ?? 0;
  if ((setupMode === "reversal" || sweepConfirmed) && opposingLiquidity < 20_000) {
    return {
      ...evaluation,
      state: "FILTERED_SKIP",
      reason: "Reversal/Sweep требует ликвидаций >= $20,000 за 180 секунд",
      trade: undefined
    };
  }
  const trade = buildTradePlan(evaluation, evaluation.setup!, {
    ...input,
    pointsDelta
  });
  const opposing = trade
    ? hasOpposingObstacle(orderBlocks, trade.direction, trade.entryPrice, trade.tp1)
    : true;
  const filtered = !trade ||
    trade.riskReward < 1.5 ||
    opposing ||
    (input.consecutiveStops ?? 0) >= 2;
  return {
    ...evaluation,
    state: filtered ? "FILTERED_SKIP" : evaluation.state,
    reason: filtered
      ? !trade
        ? "Нет подходящего OB-буфера"
        : trade.riskReward < 1.5
          ? "R:R ниже 1.5"
          : opposing
            ? "Встречный Order Block на пути к TP1"
            : "Анти-тильт: два стопа подряд"
      : evaluation.reason,
    trade: filtered ? undefined : trade
  };
}
