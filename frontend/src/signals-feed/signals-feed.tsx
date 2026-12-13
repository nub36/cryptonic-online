import { Activity, Radio } from "lucide-react";
import { SegmentedControl } from "../components-ui/segmented-control";
import { Select } from "../components-ui/select";
import { StrategyToggles } from "../components-ui/strategy-toggles";
import { filterVisibleSignals, marketEventTab, strategyPresentation } from "../lib/strategy";
import { useTerminalStore } from "../stores/terminal-store";
import type {
  MarketEvent,
  SignalDirection,
  SignalStatus,
  SignalStrategy,
  SignalType,
  Timeframe,
  TradingMode,
  TradingSignal
} from "../types";
import { MarketEventCard } from "./market-event-card";
import { SignalCard } from "./signal-card";

type FeedItem =
  | { kind: "signal"; createdAt: number; signal: TradingSignal }
  | { kind: "market-event"; createdAt: number; event: MarketEvent };

export function SignalsFeed({
  onSignalSelect
}: {
  onSignalSelect?: (item: TradingSignal | MarketEvent) => void;
}) {
  const signals = useTerminalStore((state) => state.signals);
  const marketEvents = useTerminalStore((state) => state.marketEvents);
  const activeStrategies = useTerminalStore((state) => state.activeStrategies);
  const selected = useTerminalStore((state) => state.selected);
  const filters = useTerminalStore((state) => state.filters);
  const setFilters = useTerminalStore((state) => state.setFilters);
  const selectMarket = useTerminalStore((state) => state.selectMarket);

  const filteredSignals = filterVisibleSignals(signals, activeStrategies).filter((signal) => {
    if (filters.signalType !== "all" && signal.type !== filters.signalType) return false;
    if (filters.signalMode !== "all" && signal.mode !== filters.signalMode) return false;
    if (filters.signalStrategy !== "all" && signal.strategy !== filters.signalStrategy) return false;
    if (filters.signalDirection !== "all" && signal.direction !== filters.signalDirection) return false;
    if (filters.signalStatus !== "all" && signal.status !== filters.signalStatus) return false;
    if (filters.signalTimeframe !== "all" && signal.timeframe !== filters.signalTimeframe) return false;
    return signal.rvol >= filters.minSignalVolumeRatio;
  });

  const filteredMarketEvents = marketEvents.filter((event) => {
    if (filters.signalType !== "all" && marketEventTab(event.eventType) !== filters.signalType) return false;
    if (filters.signalMode !== "all" || filters.signalStrategy !== "all") return false;
    if (filters.signalDirection !== "all" || filters.signalStatus !== "all") return false;
    if (filters.signalTimeframe !== "all") return false;
    return event.rvol >= filters.minSignalVolumeRatio;
  });

  const feedItems: FeedItem[] = [
    ...filteredSignals.map((signal) => ({
      kind: "signal" as const,
      createdAt: signal.createdAt,
      signal
    })),
    ...filteredMarketEvents.map((event) => ({
      kind: "market-event" as const,
      createdAt: event.createdAt,
      event
    }))
  ].sort((left, right) => right.createdAt - left.createdAt);

  return (
    <div className="flex min-h-[360px] flex-col sm:min-h-[560px]">
      <div className="border-b border-white/[0.06] pb-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Activity className="h-4 w-4 text-terminal-cyan" />
            Signal Intelligence
          </div>
          <div className="flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.12em] text-terminal-green">
            <Radio className="h-3 w-3 animate-pulse" /> Live
          </div>
        </div>

        <SegmentedControl<SignalType | "all">
          value={filters.signalType}
          options={[
            { value: "all", label: "Все" },
            { value: "pump", label: "Памп" },
            { value: "dump", label: "Дамп" }
          ]}
          onChange={(value) => setFilters({ signalType: value })}
        />
        <SegmentedControl<TradingMode | "all">
          className="mt-2"
          value={filters.signalMode}
          options={[
            { value: "all", label: "Любой режим" },
            { value: "scalp", label: "Скальп" },
            { value: "swing", label: "Свинг" }
          ]}
          onChange={(value) => setFilters({ signalMode: value })}
        />
        <SegmentedControl<SignalStrategy | "all">
          className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4"
          value={filters.signalStrategy}
          options={[
            { value: "all", label: "Все стратегии" },
            { value: "smc_sniper", label: strategyPresentation.smc_sniper.shortLabel },
            { value: "bollinger_breakout", label: strategyPresentation.bollinger_breakout.shortLabel },
            { value: "liquidation_reversal", label: strategyPresentation.liquidation_reversal.shortLabel },
            { value: "min_max_liquidity_ob", label: strategyPresentation.min_max_liquidity_ob.shortLabel }
          ]}
          onChange={(value) => setFilters({ signalStrategy: value })}
        />
        <div className="mt-3 border-t border-white/[0.055] pt-3">
          <StrategyToggles compact />
        </div>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <Select
            value={filters.signalDirection}
            onChange={(event) =>
              setFilters({ signalDirection: event.target.value as SignalDirection | "all" })
            }
            aria-label="Направление сигнала"
          >
            <option value="all">Любое направление</option>
            <option value="pump">Long / Pump</option>
            <option value="dump">Short / Dump</option>
            <option value="liquidation_rebound">Liquidation rebound</option>
          </Select>
          <Select
            value={filters.signalStatus}
            onChange={(event) =>
              setFilters({ signalStatus: event.target.value as SignalStatus | "all" })
            }
            aria-label="Статус сигнала"
          >
            <option value="all">Любой статус</option>
            <option value="active">Активен</option>
            <option value="breakeven_protected">BREAKEVEN_PROTECTED</option>
            <option value="tp1_hit">TP1</option>
            <option value="tp2_hit">TP2</option>
            <option value="sl_hit">Stop Loss</option>
            <option value="expired">Истек</option>
          </Select>
          <Select
            value={filters.signalTimeframe}
            onChange={(event) =>
              setFilters({ signalTimeframe: event.target.value as Timeframe | "all" })
            }
            aria-label="Таймфрейм сигнала"
          >
            <option value="all">TF: все</option>
            <option value="1m">TF: 1m</option>
            <option value="5m">TF: 5m</option>
            <option value="15m">TF: 15m</option>
            <option value="1h">TF: 1h</option>
            <option value="4h">TF: 4h</option>
            <option value="1d">TF: 1d</option>
          </Select>
          <Select
            value={filters.minSignalVolumeRatio}
            onChange={(event) => setFilters({ minSignalVolumeRatio: Number(event.target.value) })}
            aria-label="Минимальный RVOL"
          >
            <option value={0}>RVOL: любой</option>
            <option value={2.5}>RVOL: &gt;= 2.5x</option>
            <option value={3.5}>RVOL: &gt;= 3.5x</option>
            <option value={5}>RVOL: &gt;= 5x</option>
          </Select>
        </div>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto overflow-x-hidden pt-3">
        {feedItems.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.07] text-center">
            <Activity className="h-8 w-8 text-slate-700" />
            <div className="mt-3 text-xs font-medium text-slate-400">Сигналов пока нет</div>
            <div className="mt-1 max-w-[240px] text-[10px] leading-relaxed text-slate-600">
              Классификатор отслеживает органические пампы, дампы, отскоки и технические откаты.
            </div>
          </div>
        ) : (
          feedItems.map((item) =>
            item.kind === "signal" ? (
              <SignalCard
                key={item.signal.id}
                signal={item.signal}
                selected={selected.symbol === item.signal.symbol && selected.exchange === item.signal.exchange}
                onClick={() => {
                  selectMarket({
                    exchange: item.signal.exchange,
                    symbol: item.signal.symbol,
                    timeframe: item.signal.timeframe,
                    signalId: item.signal.id
                  });
                  onSignalSelect?.(item.signal);
                }}
              />
            ) : (
              <MarketEventCard
                key={item.event.id}
                event={item.event}
                onClick={() => {
                  selectMarket({
                    exchange: item.event.exchange,
                    symbol: item.event.symbol,
                    timeframe: filters.timeframe,
                    signalId: undefined
                  });
                  onSignalSelect?.(item.event);
                }}
              />
            )
          )
        )}
      </div>
    </div>
  );
}
