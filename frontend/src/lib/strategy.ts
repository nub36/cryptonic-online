import type { ActiveStrategies, MarketEvent, MarketEventType, SignalStrategy, TradingSignal } from "../types";

export const ACTIVE_STRATEGIES_STORAGE_KEY = "cryptonic_active_strategies";

export const strategyPresentation: Record<
  SignalStrategy,
  { label: string; shortLabel: string; className: string; markerLabel: string }
> = {
  smc_sniper: {
    label: "🎯 Smart Money (Снайпер)",
    shortLabel: "🎯 Smart Money",
    className: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    markerLabel: "Smart Money"
  },
  bollinger_breakout: {
    label: "🚀 Пробой Волатильности",
    shortLabel: "🚀 Пробой",
    className: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    markerLabel: "Пробой Волатильности"
  },
  liquidation_reversal: {
    label: "💥 Разворот Ликвидаций",
    shortLabel: "💥 Разворот Ликвидаций",
    className: "bg-rose-500/15 text-rose-400 border-rose-500/30",
    markerLabel: "Разворот Ликвидаций"
  },
  min_max_liquidity_ob: {
    label: "🎯 Min/Max Ликвидность (OB Buffer)",
    shortLabel: "🎯 Min/Max OB",
    className: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
    markerLabel: "Min/Max Liquidity"
  }
};

export const defaultActiveStrategies: ActiveStrategies = {
  smc_sniper: true,
  bollinger_breakout: true,
  liquidation_reversal: true,
  min_max_liquidity_ob: true
};

export function loadActiveStrategies(): ActiveStrategies {
  if (typeof window === "undefined") return { ...defaultActiveStrategies };
  try {
    const raw = window.localStorage.getItem(ACTIVE_STRATEGIES_STORAGE_KEY);
    if (!raw) return { ...defaultActiveStrategies };
    const parsed = JSON.parse(raw) as Partial<ActiveStrategies>;
    return {
      smc_sniper: parsed.smc_sniper ?? true,
      bollinger_breakout: parsed.bollinger_breakout ?? true,
      liquidation_reversal: parsed.liquidation_reversal ?? true,
      min_max_liquidity_ob: parsed.min_max_liquidity_ob ?? true
    };
  } catch {
    return { ...defaultActiveStrategies };
  }
}

export function persistActiveStrategies(activeStrategies: ActiveStrategies): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    ACTIVE_STRATEGIES_STORAGE_KEY,
    JSON.stringify(activeStrategies)
  );
}

export function isStrategyVisible(
  activeStrategies: ActiveStrategies,
  strategy: SignalStrategy
): boolean {
  return activeStrategies[strategy] !== false;
}

export function filterVisibleSignals(
  signals: readonly TradingSignal[],
  activeStrategies: ActiveStrategies
): TradingSignal[] {
  return signals.filter((signal) => isStrategyVisible(activeStrategies, signal.strategy));
}

export function marketEventTab(eventType: MarketEventType): "pump" | "dump" | "all" {
  if (eventType === "PUMP" || eventType === "SQUEEZE_PUMP") return "pump";
  if (eventType === "DUMP" || eventType === "CASCADE_DUMP") return "dump";
  return "all";
}

export function marketEventLabel(eventType: MarketEventType): string {
  switch (eventType) {
    case "PUMP":
      return "🔥 Памп";
    case "DUMP":
      return "🔻 Дамп";
    case "BOUNCE":
      return "↩️ Отскок после пролива";
    case "PULLBACK":
      return "📉 Откат к тренду";
    case "SQUEEZE_PUMP":
      return "🔥 Squeeze Pump";
    case "CASCADE_DUMP":
      return "💥 Каскадный дамп";
  }
}

export function marketEventTone(eventType: MarketEventType): "green" | "red" | "amber" | "blue" {
  if (eventType === "PUMP" || eventType === "SQUEEZE_PUMP") return "green";
  if (eventType === "DUMP" || eventType === "CASCADE_DUMP") return "red";
  if (eventType === "BOUNCE") return "amber";
  return "blue";
}

export function marketEventIsSignal(event: MarketEvent): boolean {
  return event.eventType === "PUMP" || event.eventType === "DUMP";
}
