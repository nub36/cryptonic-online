import {
  Activity,
  ArrowDownRight,
  BarChart3,
  Droplets,
  Flame,
  ListFilter,
  Radio,
  ShieldAlert,
  SlidersHorizontal,
  Zap
} from "lucide-react";
import { useState } from "react";
import { PriceChart } from "./charts/price-chart";
import { Badge } from "./components-ui/badge";
import { BottomSheet } from "./components-ui/bottom-sheet";
import { Button } from "./components-ui/button";
import { Card } from "./components-ui/card";
import { Header } from "./components-ui/header";
import { SettingsModal } from "./components-ui/settings-modal";
import { StatsPanel } from "./components-ui/stats-panel";
import { ToastStack } from "./components-ui/toast-stack";
import { FiltersPanel } from "./filters-panel/filters-panel";
import { useTerminalData } from "./hooks/use-terminal-data";
import { LiquidationStream } from "./liquidation-stream/liquidation-stream";
import { MarketOverview } from "./market-overview";
import { formatCompactUsd, formatPercent } from "./lib/format";
import { SignalsFeed } from "./signals-feed/signals-feed";
import { useTerminalStore } from "./stores/terminal-store";
import type { SignalDirection, TradingSignal } from "./types";

type SheetKind = "pump" | "dump" | "all" | "liquidations" | "stats" | "filters";

export function App() {
  useTerminalData();
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const markets = useTerminalStore((state) => state.markets);
  const selected = useTerminalStore((state) => state.selected);
  const selectMarket = useTerminalStore((state) => state.selectMarket);
  const filters = useTerminalStore((state) => state.filters);
  const setFilters = useTerminalStore((state) => state.setFilters);
  const setSettingsOpen = useTerminalStore((state) => state.setSettingsOpen);

  const openSignalSheet = (kind: "pump" | "dump" | "all") => {
    const direction: SignalDirection | "all" = kind === "all" ? "all" : kind;
    setFilters({ signalDirection: direction, signalStatus: "all" });
    setSheet(kind);
  };

  const handleSignalSelect = (_signal: TradingSignal) => {
    setSheet(null);
  };

  const quickActions = [
    {
      kind: "pump" as const,
      label: "Памп",
      icon: Flame,
      className: "text-terminal-green",
      onClick: () => openSignalSheet("pump")
    },
    {
      kind: "dump" as const,
      label: "Дамп",
      icon: ArrowDownRight,
      className: "text-terminal-red",
      onClick: () => openSignalSheet("dump")
    },
    {
      kind: "all" as const,
      label: "Все сигналы",
      icon: Zap,
      className: "text-terminal-cyan",
      onClick: () => openSignalSheet("all")
    },
    {
      kind: "liquidations" as const,
      label: "Ликвидации",
      icon: Droplets,
      className: "text-terminal-amber",
      onClick: () => setSheet("liquidations")
    },
    {
      kind: "stats" as const,
      label: "Статистика",
      icon: BarChart3,
      className: "text-blue-300",
      onClick: () => setSheet("stats")
    }
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-terminal-950 text-slate-200">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_20%_-10%,rgba(34,211,238,.08),transparent_32%),radial-gradient(circle_at_90%_5%,rgba(59,130,246,.06),transparent_28%)]" />
      <Header onOpenFilters={() => setSheet("filters")} />

      <main className="relative mx-auto max-w-[1800px] space-y-3 overflow-x-hidden p-2 sm:space-y-4 sm:p-4 lg:p-6">
        <nav className="grid grid-cols-5 gap-1 overflow-hidden rounded-xl border border-white/[0.07] bg-terminal-900/80 p-1">
          {quickActions.map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.kind}
                type="button"
                onClick={action.onClick}
                className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 py-2 text-center transition hover:bg-white/[0.06] focus:outline-none focus:ring-2 focus:ring-terminal-cyan/30"
              >
                <Icon className={`h-3.5 w-3.5 ${action.className}`} />
                <span className="w-full truncate text-[8px] font-semibold uppercase tracking-[0.06em] text-slate-400 sm:text-[9px]">
                  {action.label}
                </span>
              </button>
            );
          })}
        </nav>

        <section className="hidden overflow-hidden rounded-xl border border-white/[0.06] bg-terminal-900/70 md:block">
          <div className="flex items-center">
            <div className="flex h-11 items-center gap-2 border-r border-white/[0.06] bg-terminal-cyan/[0.055] px-4 text-[9px] font-semibold uppercase tracking-[0.15em] text-terminal-cyan">
              <Radio className="h-3.5 w-3.5 animate-pulse" /> Live market
            </div>
            <div className="flex flex-1 overflow-hidden">
              {markets.slice(0, 12).map((market) => (
                <button
                  key={`${market.exchange}:${market.symbol}`}
                  onClick={() =>
                    selectMarket({
                      exchange: market.exchange,
                      symbol: market.symbol,
                      timeframe: filters.timeframe
                    })
                  }
                  className={`flex h-11 min-w-0 flex-1 items-center justify-between gap-2 border-r border-white/[0.045] px-3 text-left transition hover:bg-white/[0.025] ${
                    selected.symbol === market.symbol && selected.exchange === market.exchange
                      ? "bg-white/[0.035]"
                      : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[10px] font-semibold text-slate-300">
                      {market.symbol}
                    </div>
                    <div className="text-[8px] uppercase tracking-[0.1em] text-slate-600">{market.exchange}</div>
                  </div>
                  <div className="shrink-0 text-right">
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

        <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-terminal-900/90 shadow-panel">
          <PriceChart />
        </section>

        <MarketOverview />

        <section className="hidden gap-4 lg:grid lg:grid-cols-[minmax(0,2.1fr)_minmax(320px,.9fr)]">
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

      <BottomSheet
        open={sheet === "pump" || sheet === "dump" || sheet === "all"}
        title={
          sheet === "pump"
            ? "Pump-сигналы"
            : sheet === "dump"
              ? "Dump-сигналы"
              : "Все сигналы"
        }
        eyebrow="Live signal feed"
        onClose={() => setSheet(null)}
      >
        <SignalsFeed onSignalSelect={handleSignalSelect} />
      </BottomSheet>

      <BottomSheet
        open={sheet === "liquidations"}
        title="Ликвидации"
        eyebrow="Derivatives flow"
        onClose={() => setSheet(null)}
      >
        <LiquidationStream />
      </BottomSheet>

      <BottomSheet
        open={sheet === "stats"}
        title="Статистика сигналов"
        eyebrow="Performance lab"
        onClose={() => setSheet(null)}
      >
        <StatsPanel />
      </BottomSheet>

      <BottomSheet
        open={sheet === "filters"}
        title="Фильтры рынка"
        eyebrow="Market settings"
        onClose={() => setSheet(null)}
      >
        <FiltersPanel />
        <Button
          variant="secondary"
          className="mt-3 w-full"
          onClick={() => {
            setSheet(null);
            setSettingsOpen(true);
          }}
        >
          <SlidersHorizontal className="h-4 w-4" />
          Расширенные настройки движка
        </Button>
      </BottomSheet>

      <SettingsModal />
      <ToastStack />
    </div>
  );
}
