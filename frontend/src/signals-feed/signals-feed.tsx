import { Activity, Radio } from "lucide-react";
import { SegmentedControl } from "../components-ui/segmented-control";
import { useTerminalStore } from "../stores/terminal-store";
import type { SignalDirection, SignalStatus } from "../types";
import { SignalCard } from "./signal-card";

export function SignalsFeed() {
  const signals = useTerminalStore((state) => state.signals);
  const selected = useTerminalStore((state) => state.selected);
  const filters = useTerminalStore((state) => state.filters);
  const setFilters = useTerminalStore((state) => state.setFilters);
  const selectMarket = useTerminalStore((state) => state.selectMarket);

  const filtered = signals.filter((signal) => {
    if (filters.signalDirection !== "all" && signal.direction !== filters.signalDirection) return false;
    if (filters.signalStatus !== "all" && signal.status !== filters.signalStatus) return false;
    return true;
  });

  return (
    <div className="flex h-full min-h-[620px] flex-col">
      <div className="border-b border-white/[0.06] p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Activity className="h-4 w-4 text-terminal-cyan" />
            Signal Intelligence
          </div>
          <div className="flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.12em] text-terminal-green">
            <Radio className="h-3 w-3 animate-pulse" /> Live
          </div>
        </div>
        <SegmentedControl<SignalDirection | "all">
          value={filters.signalDirection}
          options={[
            { value: "all", label: "Все" },
            { value: "pump", label: "Pump" },
            { value: "dump", label: "Dump" },
            { value: "liquidation_rebound", label: "Rebound" }
          ]}
          onChange={(value) => setFilters({ signalDirection: value })}
        />
        <SegmentedControl<SignalStatus | "all">
          className="mt-2"
          value={filters.signalStatus}
          options={[
            { value: "all", label: "Любой статус" },
            { value: "active", label: "Активные" },
            { value: "closed_tp", label: "TP" },
            { value: "closed_sl", label: "SL" }
          ]}
          onChange={(value) => setFilters({ signalStatus: value })}
        />
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.07] text-center">
            <Activity className="h-8 w-8 text-slate-700" />
            <div className="mt-3 text-xs font-medium text-slate-400">Сигналов пока нет</div>
            <div className="mt-1 max-w-[220px] text-[10px] leading-relaxed text-slate-600">
              Детектор отслеживает всплески объёма и ценовой импульс по топ-100 рынкам.
            </div>
          </div>
        ) : (
          filtered.map((signal) => (
            <SignalCard
              key={signal.id}
              signal={signal}
              selected={selected.symbol === signal.symbol && selected.exchange === signal.exchange}
              onClick={() =>
                selectMarket({
                  exchange: signal.exchange,
                  symbol: signal.symbol,
                  timeframe: signal.timeframe
                })
              }
            />
          ))
        )}
      </div>
    </div>
  );
}
