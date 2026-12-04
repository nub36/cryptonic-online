import { BarChart3, Flame, ListFilter, Radio, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { PriceChart } from "./charts/price-chart";
import { Badge } from "./components-ui/badge";
import { Card } from "./components-ui/card";
import { Header } from "./components-ui/header";
import { SettingsModal } from "./components-ui/settings-modal";
import { SegmentedControl } from "./components-ui/segmented-control";
import { StatsPanel } from "./components-ui/stats-panel";
import { ToastStack } from "./components-ui/toast-stack";
import { FiltersPanel } from "./filters-panel/filters-panel";
import { useTerminalData } from "./hooks/use-terminal-data";
import { LiquidationStream } from "./liquidation-stream/liquidation-stream";
import { MarketOverview } from "./market-overview";
import { formatCompactUsd, formatPercent } from "./lib/format";
import { SignalsFeed } from "./signals-feed/signals-feed";
import { useTerminalStore } from "./stores/terminal-store";

export function App() {
  useTerminalData();
  const [rightTab, setRightTab] = useState<"signals" | "stats">("signals");
  const markets = useTerminalStore((state) => state.markets);
  const selected = useTerminalStore((state) => state.selected);
  const selectMarket = useTerminalStore((state) => state.selectMarket);
  const filters = useTerminalStore((state) => state.filters);

  return (
    <div className="min-h-screen bg-terminal-950 text-slate-200">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_20%_-10%,rgba(34,211,238,.08),transparent_32%),radial-gradient(circle_at_90%_5%,rgba(59,130,246,.06),transparent_28%)]" />
      <Header />
      <main className="relative mx-auto max-w-[1800px] space-y-4 p-4 lg:p-6">
        <section className="overflow-hidden rounded-xl border border-white/[0.06] bg-terminal-900/70">
          <div className="flex items-center">
            <div className="flex h-11 items-center gap-2 border-r border-white/[0.06] bg-terminal-cyan/[0.055] px-4 text-[9px] font-semibold uppercase tracking-[0.15em] text-terminal-cyan">
              <Radio className="h-3.5 w-3.5 animate-pulse" /> Live market
            </div>
            <div className="flex flex-1 overflow-x-auto">
              {markets.slice(0, 18).map((market) => (
                <button
                  key={`${market.exchange}:${market.symbol}`}
                  onClick={() =>
                    selectMarket({
                      exchange: market.exchange,
                      symbol: market.symbol,
                      timeframe: filters.timeframe
                    })
                  }
                  className={`flex h-11 min-w-[155px] items-center justify-between gap-3 border-r border-white/[0.045] px-3 text-left transition hover:bg-white/[0.025] ${
                    selected.symbol === market.symbol && selected.exchange === market.exchange
                      ? "bg-white/[0.035]"
                      : ""
                  }`}
                >
                  <div>
                    <div className="font-mono text-[10px] font-semibold text-slate-300">{market.symbol}</div>
                    <div className="text-[8px] uppercase tracking-[0.1em] text-slate-600">{market.exchange}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-[9px] text-slate-400">{formatCompactUsd(market.quoteVolume24h)}</div>
                    <div
                      className={`font-mono text-[9px] font-semibold ${
                        market.priceChangePercent24h >= 0 ? "text-terminal-green" : "text-terminal-red"
                      }`}
                    >
                      {formatPercent(market.priceChangePercent24h)}
                    </div>
                  </div>
                </button>
              ))}
              {markets.length === 0 ? (
                <div className="flex h-11 items-center px-4 text-[9px] text-slate-600">
                  Подключение к публичным API бирж…
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <FiltersPanel />

        <section className="grid gap-4 xl:grid-cols-[minmax(0,2.1fr)_minmax(350px,.9fr)]">
          <div className="space-y-4">
            <Card className="overflow-hidden">
              <PriceChart />
            </Card>
            <MarketOverview />
          </div>
          <Card className="h-fit overflow-hidden">
            <div className="border-b border-white/[0.06] p-3">
              <SegmentedControl<"signals" | "stats">
                value={rightTab}
                options={[
                  { value: "signals", label: "Сигналы" },
                  { value: "stats", label: "Статистика сигналов" }
                ]}
                onChange={setRightTab}
              />
            </div>
            <div className="p-3">
              {rightTab === "signals" ? (
                <SignalsFeed />
              ) : (
                <div>
                  <div className="mb-3 flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-terminal-cyan" />
                    <div>
                      <div className="text-[9px] uppercase tracking-[0.15em] text-slate-600">Performance lab</div>
                      <div className="text-sm font-semibold text-white">Статистика сигналов</div>
                    </div>
                  </div>
                  <StatsPanel />
                </div>
              )}
            </div>
          </Card>
        </section>

        <section className="grid gap-4 xl:grid-cols-[minmax(0,2.1fr)_minmax(350px,.9fr)]">
          <LiquidationStream />
          <Card className="p-4">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-terminal-amber" />
              <h2 className="text-sm font-semibold text-white">Risk Engine</h2>
            </div>
            <div className="mt-4 space-y-3">
              {[
                { label: "Volume anomaly", value: "30m baseline · 1–5m burst", color: "bg-terminal-cyan" },
                { label: "Price impulse", value: "N-candle displacement", color: "bg-terminal-blue" },
                { label: "Volatility model", value: "ATR(14) dynamic risk", color: "bg-terminal-amber" },
                { label: "Execution map", value: "Entry · TP1 · TP2 · TP3 · SL", color: "bg-terminal-green" }
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-3 rounded-lg border border-white/[0.055] bg-white/[0.018] p-3">
                  <div className={`h-8 w-1 rounded-full ${item.color}`} />
                  <div>
                    <div className="text-[9px] uppercase tracking-[0.12em] text-slate-600">{item.label}</div>
                    <div className="mt-1 text-[10px] text-slate-300">{item.value}</div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-terminal-amber/15 bg-terminal-amber/[0.055] p-3">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-terminal-amber" />
              <div className="text-[9px] leading-relaxed text-slate-500">
                Терминал предоставляет аналитические сигналы и автоматические уровни риска. Результаты
                не гарантируются: всегда используйте собственный риск-менеджмент и торгуйте только риск-капиталом.
              </div>
            </div>
          </Card>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.055] pb-2 pt-4 text-[9px] text-slate-700">
          <div className="flex items-center gap-2">
            <Badge tone="blue">Cryptonic Online</Badge>
            <span>Real-time crypto intelligence terminal</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <ListFilter className="h-3 w-3" /> Public exchange APIs
            </span>
            <span>Не является инвестиционной рекомендацией</span>
          </div>
        </footer>
      </main>
      <SettingsModal />
      <ToastStack />
    </div>
  );
}
