import { BarChart3, ChevronRight, SearchX } from "lucide-react";
import { Badge } from "./components-ui/badge";
import { Card, PanelHeader } from "./components-ui/card";
import { formatCompactUsd, formatPercent, formatPrice } from "./lib/format";
import { useTerminalStore } from "./stores/terminal-store";

export function MarketOverview() {
  const markets = useTerminalStore((state) => state.markets);
  const filters = useTerminalStore((state) => state.filters);
  const selected = useTerminalStore((state) => state.selected);
  const selectMarket = useTerminalStore((state) => state.selectMarket);
  const query = filters.search.trim().toLowerCase();
  const filtered = markets
    .filter((market) => filters.exchange === "all" || market.exchange === filters.exchange)
    .filter((market) => market.quoteVolume24h >= filters.min24hVolumeUsdt)
    .filter((market) => Math.abs(market.priceChangePercent24h) >= filters.minVolatilityPercent)
    .filter((market) => !query || market.symbol.toLowerCase().includes(query))
    .slice(0, 100);

  const chooseMarket = (exchange: typeof selected.exchange, symbol: string) => {
    selectMarket({ exchange, symbol, timeframe: filters.timeframe });
  };

  return (
    <Card className="overflow-hidden">
      <PanelHeader
        eyebrow="Aggregated universe"
        title="Top-100 Market Pulse"
        action={<Badge tone="blue">{filtered.length} markets</Badge>}
      />
      <div className="overflow-hidden">
        <table className="hidden w-full text-left sm:table">
          <thead className="text-[9px] uppercase tracking-[0.12em] text-slate-600">
            <tr>
              <th className="px-4 py-2.5 font-medium">Символ</th>
              <th className="px-3 py-2.5 font-medium">Биржа</th>
              <th className="px-3 py-2.5 text-right font-medium">Цена</th>
              <th className="px-3 py-2.5 text-right font-medium">24H</th>
              <th className="px-3 py-2.5 text-right font-medium">Объём</th>
              <th className="px-4 py-2.5 text-right font-medium">Spread</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((market) => (
              <tr
                key={`${market.exchange}:${market.symbol}`}
                onClick={() => chooseMarket(market.exchange, market.symbol)}
                className={`cursor-pointer border-t border-white/[0.045] text-[10px] transition hover:bg-white/[0.025] ${
                  selected.symbol === market.symbol && selected.exchange === market.exchange
                    ? "bg-terminal-cyan/[0.035]"
                    : ""
                }`}
              >
                <td className="px-4 py-2.5">
                  <div className="flex items-center gap-2 font-mono font-semibold text-slate-200">
                    <BarChart3 className="h-3.5 w-3.5 text-slate-600" />
                    {market.symbol}
                  </div>
                </td>
                <td className="px-3 py-2.5">
                  <Badge>{market.exchange}</Badge>
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                  {formatPrice(market.lastPrice)}
                </td>
                <td
                  className={`px-3 py-2.5 text-right font-mono font-semibold ${
                    market.priceChangePercent24h >= 0 ? "text-terminal-green" : "text-terminal-red"
                  }`}
                >
                  {formatPercent(market.priceChangePercent24h)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono text-slate-400">
                  {formatCompactUsd(market.quoteVolume24h)}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                    {market.spreadBps.toFixed(1)} bps <ChevronRight className="h-3 w-3" />
                  </span>
                </td>
              </tr>
            ))}
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <div className="flex h-32 flex-col items-center justify-center text-slate-600">
                    <SearchX className="h-6 w-6" />
                    <div className="mt-2 text-[10px]">Нет рынков под текущие фильтры</div>
                  </div>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>

        <div className="divide-y divide-white/[0.045] sm:hidden">
          {filtered.map((market) => (
            <button
              key={`${market.exchange}:${market.symbol}`}
              type="button"
              onClick={() => chooseMarket(market.exchange, market.symbol)}
              className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition ${
                selected.symbol === market.symbol && selected.exchange === market.exchange
                  ? "bg-terminal-cyan/[0.04]"
                  : ""
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-1.5">
                  <BarChart3 className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                  <span className="truncate font-mono text-[11px] font-semibold text-slate-200">
                    {market.symbol}
                  </span>
                  <Badge className="shrink-0">{market.exchange}</Badge>
                </div>
                <div className="mt-1 text-[9px] text-slate-600">
                  Vol {formatCompactUsd(market.quoteVolume24h)}
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div className="font-mono text-[10px] text-slate-300">{formatPrice(market.lastPrice)}</div>
                <div
                  className={`mt-1 font-mono text-[10px] font-semibold ${
                    market.priceChangePercent24h >= 0 ? "text-terminal-green" : "text-terminal-red"
                  }`}
                >
                  {formatPercent(market.priceChangePercent24h)}
                </div>
              </div>
            </button>
          ))}
          {filtered.length === 0 ? (
            <div className="flex h-32 flex-col items-center justify-center text-slate-600">
              <SearchX className="h-6 w-6" />
              <div className="mt-2 text-[10px]">Нет рынков под текущие фильтры</div>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
