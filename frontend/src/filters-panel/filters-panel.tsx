import { Search, SlidersHorizontal } from "lucide-react";
import { Badge } from "../components-ui/badge";
import { SegmentedControl } from "../components-ui/segmented-control";
import { Select } from "../components-ui/select";
import { StrategyToggles } from "../components-ui/strategy-toggles";
import { useTerminalStore } from "../stores/terminal-store";
import type { ExchangeName, Timeframe } from "../types";

export function FiltersPanel() {
  const filters = useTerminalStore((state) => state.filters);
  const selected = useTerminalStore((state) => state.selected);
  const setFilters = useTerminalStore((state) => state.setFilters);
  const selectMarket = useTerminalStore((state) => state.selectMarket);

  return (
    <div className="rounded-xl border border-white/[0.07] bg-terminal-900/90 p-3">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          <SlidersHorizontal className="h-4 w-4 text-terminal-cyan" />
          Фильтры рынка
        </div>
        <Badge tone="blue">Top 100 USDT</Badge>
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(220px,1.15fr)_minmax(320px,1.85fr)_minmax(160px,.8fr)_minmax(180px,.9fr)]">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-600" />
          <input
            value={filters.search}
            onChange={(event) => setFilters({ search: event.target.value })}
            placeholder="Поиск монеты…"
            className="h-9 w-full rounded-lg border border-white/10 bg-terminal-850 pl-9 pr-3 text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:border-terminal-cyan/50"
          />
        </label>
        <SegmentedControl<ExchangeName | "all">
          value={filters.exchange}
          options={[
            { value: "all", label: "Все" },
            { value: "binance", label: "Binance" },
            { value: "kucoin", label: "KuCoin" },
            { value: "gateio", label: "Gate" },
            { value: "bingx", label: "BingX" }
          ]}
          onChange={(exchange) => setFilters({ exchange })}
        />
        <Select
          value={filters.min24hVolumeUsdt}
          onChange={(event) => setFilters({ min24hVolumeUsdt: Number(event.target.value) })}
        >
          <option value={1_000_000}>Volume &gt; $1M</option>
          <option value={10_000_000}>Volume &gt; $10M</option>
          <option value={50_000_000}>Volume &gt; $50M</option>
          <option value={100_000_000}>Volume &gt; $100M</option>
        </Select>
        <div>
          <div className="mb-1 flex justify-between text-[9px] uppercase tracking-[0.12em] text-slate-600">
            <span>Volatility</span>
            <span className="font-mono text-slate-400">{filters.minVolatilityPercent.toFixed(1)}%</span>
          </div>
          <input
            type="range"
            min="0"
            max="10"
            step="0.5"
            value={filters.minVolatilityPercent}
            onChange={(event) => setFilters({ minVolatilityPercent: Number(event.target.value) })}
            className="h-9 w-full accent-terminal-cyan"
          />
        </div>
      </div>
      <div className="mt-3 border-t border-white/[0.055] pt-3">
        <StrategyToggles />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.055] pt-3">
        <span className="mr-1 text-[9px] uppercase tracking-[0.14em] text-slate-600">Analysis timeframe</span>
        <SegmentedControl<Timeframe>
          className="w-full max-w-xl"
          value={filters.timeframe}
          options={[
            { value: "1m", label: "1m" },
            { value: "5m", label: "5m" },
            { value: "15m", label: "15m" },
            { value: "1h", label: "1H" },
            { value: "4h", label: "4H" },
            { value: "1d", label: "1D" }
          ]}
          onChange={(timeframe) => {
            setFilters({ timeframe });
            selectMarket({ ...selected, timeframe });
          }}
        />
      </div>
    </div>
  );
}
