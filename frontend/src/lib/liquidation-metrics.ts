import type { LiquidationEvent, Timeframe } from "../types";

export interface LiquidationFlowSummary {
  totalUsd: number;
  longUsd: number;
  shortUsd: number;
  longCount: number;
  shortCount: number;
  whaleCount: number;
  netUsd: number;
}

export interface LiquidationHourBucket {
  start: number;
  label: string;
  totalUsd: number;
  longUsd: number;
  shortUsd: number;
}

export interface LiquidationLeader {
  symbol: string;
  totalUsd: number;
  longUsd: number;
  shortUsd: number;
  count: number;
}

export interface LiquidationChartMarker {
  time: number;
  position: "aboveBar" | "belowBar";
  color: string;
  shape: "circle";
  text: string;
}

const timeframeSeconds: Record<Timeframe, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3_600,
  "4h": 14_400,
  "1d": 86_400
};

export function liquidationUsdValue(event: LiquidationEvent): number {
  return event.usdValue ?? event.notionalUsdt ?? 0;
}

export function summarizeLiquidations(events: LiquidationEvent[]): LiquidationFlowSummary {
  const summary = events.reduce((accumulator, event) => {
    const usdValue = liquidationUsdValue(event);
    if (event.side === "long") {
      accumulator.longUsd += usdValue;
      accumulator.longCount += 1;
    } else {
      accumulator.shortUsd += usdValue;
      accumulator.shortCount += 1;
    }
    if (usdValue >= 100_000) accumulator.whaleCount += 1;
    accumulator.totalUsd += usdValue;
    return accumulator;
  }, {
    totalUsd: 0,
    longUsd: 0,
    shortUsd: 0,
    longCount: 0,
    shortCount: 0,
    whaleCount: 0,
    netUsd: 0
  });
  summary.netUsd = summary.shortUsd - summary.longUsd;
  return summary;
}

export function buildHourlyLiquidationBuckets(
  events: LiquidationEvent[],
  bucketCount = 12,
  now = Date.now()
): LiquidationHourBucket[] {
  const hour = 3_600_000;
  const start = Math.floor((now - (bucketCount - 1) * hour) / hour) * hour;
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const bucketStart = start + index * hour;
    return {
      start: bucketStart,
      label: new Intl.DateTimeFormat("ru-RU", { hour: "2-digit" }).format(bucketStart),
      totalUsd: 0,
      longUsd: 0,
      shortUsd: 0
    };
  });

  for (const event of events) {
    const timestamp = event.timestamp > 10_000_000_000 ? event.timestamp : event.timestamp * 1_000;
    const index = Math.floor((timestamp - start) / hour);
    if (index < 0 || index >= buckets.length) continue;
    const usdValue = liquidationUsdValue(event);
    buckets[index].totalUsd += usdValue;
    if (event.side === "long") buckets[index].longUsd += usdValue;
    else buckets[index].shortUsd += usdValue;
  }
  return buckets;
}

export function buildLiquidationLeaders(
  events: LiquidationEvent[],
  limit = 5
): LiquidationLeader[] {
  const leaders = new Map<string, LiquidationLeader>();
  for (const event of events) {
    const current = leaders.get(event.symbol) ?? {
      symbol: event.symbol,
      totalUsd: 0,
      longUsd: 0,
      shortUsd: 0,
      count: 0
    };
    const usdValue = liquidationUsdValue(event);
    current.totalUsd += usdValue;
    current.count += 1;
    if (event.side === "long") current.longUsd += usdValue;
    else current.shortUsd += usdValue;
    leaders.set(event.symbol, current);
  }
  return [...leaders.values()]
    .sort((left, right) => right.totalUsd - left.totalUsd)
    .slice(0, limit);
}

function markerAmount(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}K`;
  return `$${value.toFixed(0)}`;
}

function matchesMarket(
  event: LiquidationEvent,
  symbol: string,
  exchange: string
): boolean {
  const normalizeExchange = (value: string) => value.toLowerCase().replace(/\s+/g, "");
  return event.symbol === symbol && normalizeExchange(event.exchange).includes(normalizeExchange(exchange));
}

export function buildLiquidationChartMarkers(
  events: LiquidationEvent[],
  symbol: string,
  exchange: string,
  timeframe: Timeframe,
  limit = 50
): LiquidationChartMarker[] {
  const bucketSeconds = timeframeSeconds[timeframe];
  const grouped = new Map<number, LiquidationEvent[]>();
  for (const event of events) {
    if (!matchesMarket(event, symbol, exchange)) continue;
    const timestamp = event.timestamp > 10_000_000_000 ? event.timestamp : event.timestamp * 1_000;
    const bucket = Math.floor(timestamp / 1_000 / bucketSeconds) * bucketSeconds;
    const current = grouped.get(bucket) ?? [];
    current.push(event);
    grouped.set(bucket, current);
  }

  return [...grouped.entries()]
    .map(([time, bucketEvents]) => {
      const event = bucketEvents.reduce((largest, candidate) =>
        liquidationUsdValue(candidate) > liquidationUsdValue(largest) ? candidate : largest
      );
      const usdValue = liquidationUsdValue(event);
      return {
        time,
        position: event.side === "long" ? "aboveBar" as const : "belowBar" as const,
        color: event.side === "long" ? "#f05252" : "#24c78b",
        shape: "circle" as const,
        text: `${event.side === "long" ? "L" : "S"} ${markerAmount(usdValue)}`
      };
    })
    .sort((left, right) => left.time - right.time)
    .slice(-limit);
}
