import type {
  ActiveStrategies,
  LiquidationEvent,
  NotificationItem,
  TradingSignal
} from "../types";

export const LARGE_LIQUIDATION_USD = 50_000;

export function liquidationUsdValue(liquidation: LiquidationEvent): number {
  return liquidation.usdValue ?? liquidation.notionalUsdt ?? 0;
}

export function buildNotificationItems({
  signals,
  liquidations,
  activeStrategies,
  clearedAt = 0,
  limit = 30
}: {
  signals: readonly TradingSignal[];
  liquidations: readonly LiquidationEvent[];
  activeStrategies: ActiveStrategies;
  clearedAt?: number;
  limit?: number;
}): NotificationItem[] {
  const signalItems: NotificationItem[] = signals
    .filter((signal) => activeStrategies[signal.strategy] && signal.createdAt > clearedAt)
    .map((signal) => ({
      id: `signal:${signal.id}`,
      type: "signal",
      createdAt: signal.createdAt,
      signal
    }));

  const liquidationItems: NotificationItem[] = liquidations
    .filter(
      (liquidation) =>
        liquidationUsdValue(liquidation) >= LARGE_LIQUIDATION_USD &&
        liquidation.createdAt > clearedAt
    )
    .map((liquidation) => ({
      id: `liquidation:${liquidation.id}`,
      type: "liquidation",
      createdAt: liquidation.createdAt,
      liquidation
    }));

  return [...signalItems, ...liquidationItems]
    .sort((left, right) => right.createdAt - left.createdAt)
    .slice(0, Math.max(0, limit));
}
