import {
  Activity,
  BarChart3,
  Crown,
  Droplets,
  Flame,
  Loader2,
  Radio,
  SearchX,
  TrendingUp
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "../components-ui/badge";
import { Card, PanelHeader } from "../components-ui/card";
import { PushNotificationControl } from "../components-ui/push-notification-control";
import { apiGet } from "../lib/api";
import { formatCompactUsd, formatPrice, formatRelativeTime, formatTime } from "../lib/format";
import {
  buildHourlyLiquidationBuckets,
  buildLiquidationLeaders,
  liquidationUsdValue,
  summarizeLiquidations
} from "../lib/liquidation-metrics";
import { cn } from "../lib/utils";
import { useTerminalStore } from "../stores/terminal-store";
import type { LiquidationEvent } from "../types";

const amountFilters = [
  { value: 5_000, label: "Все $5k" },
  { value: 25_000, label: "$25k+" },
  { value: 100_000, label: "Киты $100k+" }
];

type View = "stream" | "analysis" | "leaders";
type SideFilter = "all" | "long" | "short";

function exchangeName(exchange: string): "binance" | "kucoin" | "gateio" | "bingx" {
  const normalized = exchange.toLowerCase();
  if (normalized.includes("kucoin")) return "kucoin";
  if (normalized.includes("gate")) return "gateio";
  if (normalized.includes("bingx")) return "bingx";
  return "binance";
}

function shortTime(timestamp: number): string {
  return formatTime(timestamp).slice(0, 5);
}

function SideBadge({ side, compact = false }: { side: LiquidationEvent["side"]; compact?: boolean }) {
  return (
    <Badge
      tone={side === "long" ? "red" : "green"}
      className={cn(
        "justify-center whitespace-nowrap px-1.5 py-1 text-[8px] tracking-[0.08em]",
        compact ? "min-w-[52px]" : "min-w-[58px]"
      )}
    >
      {side === "long" ? "LONG" : "SHORT"}
    </Badge>
  );
}

function SummaryTile({
  label,
  value,
  detail,
  tone
}: {
  label: string;
  value: string;
  detail: string;
  tone: "cyan" | "red" | "green" | "amber";
}) {
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.018] px-2 py-2">
      <div className="truncate text-[8px] font-semibold uppercase tracking-[0.12em] text-slate-600">{label}</div>
      <div
        className={cn(
          "mt-1 truncate font-mono text-sm font-semibold",
          tone === "cyan" && "text-terminal-cyan",
          tone === "red" && "text-terminal-red",
          tone === "green" && "text-terminal-green",
          tone === "amber" && "text-terminal-amber"
        )}
      >
        {value}
      </div>
      <div className="mt-0.5 truncate text-[8px] text-slate-600">{detail}</div>
    </div>
  );
}

function StreamRow({
  liquidation,
  onSelect
}: {
  liquidation: LiquidationEvent;
  onSelect: () => void;
}) {
  const amount = liquidationUsdValue(liquidation);
  return (
    <button
      type="button"
      onClick={onSelect}
      className="grid w-full grid-cols-[46px_minmax(0,1fr)_58px_78px] items-center gap-2 border-t border-white/[0.045] px-2 py-2 text-left transition hover:bg-white/[0.03] sm:grid-cols-[72px_minmax(0,1fr)_82px_100px_92px] sm:px-3"
    >
      <div className="min-w-0">
        <div className="font-mono text-[9px] text-slate-400">{shortTime(liquidation.timestamp)}</div>
        <div className="mt-0.5 truncate text-[8px] text-slate-700">{formatRelativeTime(liquidation.timestamp)}</div>
      </div>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-mono text-[10px] font-semibold text-slate-200">{liquidation.symbol}</span>
          <span className="hidden truncate text-[8px] uppercase tracking-[0.1em] text-slate-600 sm:inline">
            {liquidation.exchange}
          </span>
        </div>
        <div className="mt-0.5 truncate font-mono text-[8px] text-slate-600">
          {formatPrice(liquidation.price)}
          <span className="sm:hidden"> · {liquidation.exchange}</span>
        </div>
      </div>
      <SideBadge side={liquidation.side} compact />
      <div className="hidden text-right font-mono text-[9px] text-slate-500 sm:block">
        {formatPrice(liquidation.price)}
      </div>
      <div
        className={cn(
          "truncate text-right font-mono text-[11px] font-semibold",
          liquidation.side === "long" ? "text-terminal-red" : "text-terminal-green"
        )}
      >
        {formatCompactUsd(amount)}
      </div>
    </button>
  );
}

export function LiquidationStream({ embedded = false }: { embedded?: boolean }) {
  const liquidations = useTerminalStore((state) => state.liquidations);
  const setLiquidations = useTerminalStore((state) => state.setLiquidations);
  const selectMarket = useTerminalStore((state) => state.selectMarket);
  const [minUsd, setMinUsd] = useState(5_000);
  const [sideFilter, setSideFilter] = useState<SideFilter>("all");
  const [view, setView] = useState<View>("stream");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    void apiGet<LiquidationEvent[]>("/api/liquidations?limit=500&min_usd=5000")
      .then((history) => {
        if (!cancelled) setLiquidations(history);
      })
      .catch((reason: unknown) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "Не удалось загрузить историю ликвидаций");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [setLiquidations]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return liquidations.filter((liquidation) => {
      const amount = liquidationUsdValue(liquidation);
      if (amount < minUsd) return false;
      if (sideFilter !== "all" && liquidation.side !== sideFilter) return false;
      return query.length === 0 || liquidation.symbol.toLowerCase().includes(query);
    });
  }, [liquidations, minUsd, search, sideFilter]);

  const summary = useMemo(() => summarizeLiquidations(filtered), [filtered]);
  const allSummary = useMemo(() => summarizeLiquidations(liquidations), [liquidations]);
  const hourly = useMemo(() => buildHourlyLiquidationBuckets(liquidations, 12), [liquidations]);
  const leaders = useMemo(() => buildLiquidationLeaders(liquidations, 5), [liquidations]);
  const maxHourly = Math.max(...hourly.map((bucket) => bucket.totalUsd), 1);

  const chooseLiquidation = (liquidation: LiquidationEvent) => {
    selectMarket({
      exchange: exchangeName(liquidation.exchange),
      symbol: liquidation.symbol,
      timeframe: "1m"
    });
  };

  return (
    <Card className={cn("overflow-hidden", embedded && "border-0 bg-transparent shadow-none")}>
      {!embedded ? (
        <PanelHeader
          eyebrow="Derivatives flow"
          title="Ликвидации в реальном времени"
          action={
            <div className="flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.12em] text-terminal-green">
              <Radio className="h-3 w-3 animate-pulse" /> Stream
            </div>
          }
        />
      ) : (
        <div className="flex items-center justify-between border-b border-white/[0.06] px-1 pb-2">
          <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.14em] text-terminal-green">
            <Radio className="h-3 w-3 animate-pulse" /> Live derivatives flow
          </div>
          <span className="font-mono text-[9px] text-slate-600">{liquidations.length}/500</span>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5 px-2 py-2">
        <SummaryTile
          label="Поток"
          value={formatCompactUsd(summary.totalUsd)}
          detail={`${filtered.length} событий`}
          tone="cyan"
        />
        <SummaryTile
          label="Long rekt"
          value={formatCompactUsd(summary.longUsd)}
          detail={`${summary.longCount} событий`}
          tone="red"
        />
        <SummaryTile
          label="Short rekt"
          value={formatCompactUsd(summary.shortUsd)}
          detail={`${summary.shortCount} событий`}
          tone="green"
        />
      </div>

      <div className="flex gap-1 overflow-x-auto border-y border-white/[0.06] px-2 py-1.5">
        {([
          ["stream", "Лента", Activity],
          ["analysis", "Аналитика", BarChart3],
          ["leaders", "Лидеры", Crown]
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setView(key)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[9px] font-semibold transition",
              view === key
                ? "border border-terminal-amber/30 bg-terminal-amber/10 text-terminal-amber"
                : "border border-transparent text-slate-500 hover:text-slate-200"
            )}
          >
            <Icon className="h-3 w-3" />
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-2 border-b border-white/[0.06] px-2 py-2">
        <PushNotificationControl compact />
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[8px] font-semibold uppercase tracking-[0.12em] text-slate-600">Сумма</span>
          {amountFilters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setMinUsd(filter.value)}
              className={cn(
                "rounded-lg border px-2 py-1.5 text-[8px] font-semibold transition",
                minUsd === filter.value
                  ? "border-terminal-amber/40 bg-terminal-amber/10 text-terminal-amber"
                  : "border-white/[0.07] text-slate-500 hover:text-slate-200"
              )}
            >
              {filter.label}
            </button>
          ))}
          {(["all", "long", "short"] as const).map((side) => (
            <button
              key={side}
              type="button"
              onClick={() => setSideFilter(side)}
              className={cn(
                "rounded-lg border px-2 py-1.5 text-[8px] font-semibold transition",
                sideFilter === side
                  ? "border-white/15 bg-white/[0.08] text-white"
                  : "border-white/[0.07] text-slate-500 hover:text-slate-200"
              )}
            >
              {side === "all" ? "Все" : side === "long" ? "Long" : "Short"}
            </button>
          ))}
          <label className="ml-auto flex min-w-[112px] flex-1 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-terminal-950/50 px-2 py-1.5 sm:flex-none">
            <SearchX className="h-3 w-3 shrink-0 text-slate-600" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Монета"
              aria-label="Поиск монеты"
              className="min-w-0 w-full bg-transparent text-[9px] text-slate-200 outline-none placeholder:text-slate-700"
            />
          </label>
        </div>
      </div>

      <div className="max-h-[430px] overflow-y-auto overflow-x-hidden">
        {loading ? (
          <div className="flex h-40 items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Загрузка истории ликвидаций…
          </div>
        ) : error ? (
          <div className="flex h-40 items-center justify-center px-4 text-center text-xs text-terminal-red">{error}</div>
        ) : view === "stream" ? (
          filtered.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center text-slate-600">
              <SearchX className="h-7 w-7" />
              <div className="mt-2 text-[10px]">Нет ликвидаций под выбранный фильтр</div>
            </div>
          ) : (
            <>
              <div className="hidden grid-cols-[72px_minmax(0,1fr)_82px_100px_92px] gap-2 border-b border-white/[0.045] px-3 py-2 text-[8px] font-semibold uppercase tracking-[0.12em] text-slate-600 sm:grid">
                <span>Время</span>
                <span>Монета / биржа</span>
                <span>Тип</span>
                <span className="text-right">Цена</span>
                <span className="text-right">Сумма</span>
              </div>
              <div className="hidden sm:block">
                {filtered.map((liquidation) => (
                  <StreamRow
                    key={liquidation.id}
                    liquidation={liquidation}
                    onSelect={() => chooseLiquidation(liquidation)}
                  />
                ))}
              </div>
              <div className="sm:hidden">
                {filtered.map((liquidation) => (
                  <StreamRow
                    key={liquidation.id}
                    liquidation={liquidation}
                    onSelect={() => chooseLiquidation(liquidation)}
                  />
                ))}
              </div>
            </>
          )
        ) : view === "analysis" ? (
          <div className="space-y-2 p-2">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-2.5">
              <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                <span>Профиль потока</span>
                <span className="font-mono text-slate-600">{formatCompactUsd(allSummary.totalUsd)}</span>
              </div>
              <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="bg-terminal-red"
                  style={{ width: `${allSummary.totalUsd ? (allSummary.longUsd / allSummary.totalUsd) * 100 : 50}%` }}
                />
                <div
                  className="bg-terminal-green"
                  style={{ width: `${allSummary.totalUsd ? (allSummary.shortUsd / allSummary.totalUsd) * 100 : 50}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[9px]">
                <span className="text-terminal-red">Long {formatCompactUsd(allSummary.longUsd)}</span>
                <span className="text-terminal-green">Short {formatCompactUsd(allSummary.shortUsd)}</span>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-2.5">
              <div className="flex items-center justify-between text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                <span>Ликвидации по часам</span>
                <span className="text-[8px] text-slate-700">последние 12 часов</span>
              </div>
              <div className="mt-3 flex h-24 items-end gap-1">
                {hourly.map((bucket) => (
                  <div key={bucket.start} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                    <div className="flex h-16 w-full items-end gap-0.5">
                      <div
                        className="min-h-[2px] flex-1 rounded-t-sm bg-terminal-red/80"
                        style={{ height: `${Math.max(2, (bucket.longUsd / maxHourly) * 100)}%` }}
                      />
                      <div
                        className="min-h-[2px] flex-1 rounded-t-sm bg-terminal-green/80"
                        style={{ height: `${Math.max(2, (bucket.shortUsd / maxHourly) * 100)}%` }}
                      />
                    </div>
                    <span className="truncate text-[7px] text-slate-700">{bucket.label}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-3 text-[8px] text-slate-600">
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-terminal-red" /> Long</span>
                <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-terminal-green" /> Short</span>
                <span className="ml-auto">Пик {formatCompactUsd(maxHourly)}</span>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-2.5">
              <div className="flex items-center gap-2 text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                <TrendingUp className="h-3 w-3 text-terminal-amber" /> Крупные события
              </div>
              <div className="mt-2 space-y-1.5">
                {filtered.slice(0, 3).map((liquidation) => (
                  <div key={liquidation.id} className="flex items-center justify-between gap-2 text-[9px]">
                    <span className="truncate font-mono text-slate-300">{liquidation.symbol}</span>
                    <span className={liquidation.side === "long" ? "text-terminal-red" : "text-terminal-green"}>
                      {formatCompactUsd(liquidationUsdValue(liquidation))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5 p-2">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.018] px-2.5 py-2 text-[9px] text-slate-500">
              Лидеры по объему ликвидаций в загруженном потоке
            </div>
            {leaders.map((leader, index) => {
              const maxTotal = leaders[0]?.totalUsd || 1;
              return (
                <button
                  key={leader.symbol}
                  type="button"
                  onClick={() => {
                    const match = liquidations.find((liquidation) => liquidation.symbol === leader.symbol);
                    if (match) chooseLiquidation(match);
                  }}
                  className="w-full rounded-xl border border-white/[0.06] bg-white/[0.018] px-2.5 py-2 text-left transition hover:bg-white/[0.035]"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-4 text-center font-mono text-[9px] text-slate-700">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[10px] font-semibold text-slate-200">{leader.symbol}</span>
                    <span className="font-mono text-[10px] font-semibold text-terminal-amber">{formatCompactUsd(leader.totalUsd)}</span>
                  </div>
                  <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="bg-terminal-red" style={{ width: `${(leader.longUsd / maxTotal) * 100}%` }} />
                    <div className="bg-terminal-green" style={{ width: `${(leader.shortUsd / maxTotal) * 100}%` }} />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[8px] text-slate-600">
                    <span>Long {formatCompactUsd(leader.longUsd)}</span>
                    <span>Short {formatCompactUsd(leader.shortUsd)}</span>
                    <span>{leader.count} событий</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-2 py-2 text-[8px] text-slate-600 sm:px-3">
        <span className="flex items-center gap-1.5">
          <Flame className="h-3 w-3 text-terminal-amber" /> Каскады создают rebound-сигналы
        </span>
        <span className="flex items-center gap-1.5">
          <Droplets className="h-3 w-3 text-terminal-cyan" /> История: последние 500 событий
        </span>
      </div>
    </Card>
  );
}
