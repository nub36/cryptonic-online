import {
  Coins,
  Flame,
  Loader2,
  Radio,
  SearchX
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "../components-ui/badge";
import { Card, PanelHeader } from "../components-ui/card";
import { PushNotificationControl } from "../components-ui/push-notification-control";
import { apiGet } from "../lib/api";
import { formatPrice, formatRelativeTime, formatTime, formatUsd } from "../lib/format";
import { cn } from "../lib/utils";
import { useTerminalStore } from "../stores/terminal-store";
import type { LiquidationEvent } from "../types";

const amountFilters = [
  { value: 5_000, label: "Все от $5k" },
  { value: 25_000, label: "Крупные $25k+" },
  { value: 100_000, label: "Киты $100k+" }
];

function exchangeName(exchange: string): "binance" | "kucoin" | "gateio" | "bingx" {
  const normalized = exchange.toLowerCase();
  if (normalized.includes("kucoin")) return "kucoin";
  if (normalized.includes("gate")) return "gateio";
  if (normalized.includes("bingx")) return "bingx";
  return "binance";
}

export function LiquidationStream() {
  const liquidations = useTerminalStore((state) => state.liquidations);
  const setLiquidations = useTerminalStore((state) => state.setLiquidations);
  const selectMarket = useTerminalStore((state) => state.selectMarket);
  const [minUsd, setMinUsd] = useState(5_000);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    void apiGet<LiquidationEvent[]>("/api/liquidations?limit=100&min_usd=5000")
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

  const filtered = useMemo(
    () => liquidations.filter((liquidation) => (liquidation.usdValue ?? liquidation.notionalUsdt) >= minUsd),
    [liquidations, minUsd]
  );

  const chooseLiquidation = (liquidation: LiquidationEvent) => {
    selectMarket({
      exchange: exchangeName(liquidation.exchange),
      symbol: liquidation.symbol,
      timeframe: "1m"
    });
  };

  return (
    <Card className="overflow-hidden">
      <PanelHeader
        eyebrow="Derivatives flow"
        title="Ликвидации в реальном времени"
        action={
          <div className="flex items-center gap-1.5 text-[9px] font-medium uppercase tracking-[0.12em] text-terminal-green">
            <Radio className="h-3 w-3 animate-pulse" /> Stream
          </div>
        }
      />

      <div className="border-b border-white/[0.06] px-3 py-3 sm:px-4">
        <PushNotificationControl compact />
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-600">
            Фильтр суммы
          </span>
          {amountFilters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setMinUsd(filter.value)}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 text-[9px] font-semibold transition",
                minUsd === filter.value
                  ? "border-terminal-amber/40 bg-terminal-amber/10 text-terminal-amber"
                  : "border-white/[0.07] text-slate-500 hover:text-slate-200"
              )}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-[420px] overflow-y-auto overflow-x-hidden">
        {loading ? (
          <div className="flex h-40 items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Загрузка истории ликвидаций…
          </div>
        ) : error ? (
          <div className="flex h-40 items-center justify-center px-4 text-center text-xs text-terminal-red">
            {error}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center text-slate-600">
            <SearchX className="h-7 w-7" />
            <div className="mt-2 text-[10px]">Нет ликвидаций под выбранный фильтр</div>
          </div>
        ) : (
          <>
            <table className="hidden w-full text-left sm:table">
              <thead className="sticky top-0 bg-terminal-900 text-[9px] uppercase tracking-[0.12em] text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Время</th>
                  <th className="px-3 py-2.5 font-medium">Монета</th>
                  <th className="px-3 py-2.5 font-medium">Биржа</th>
                  <th className="px-3 py-2.5 font-medium">Сторона</th>
                  <th className="px-3 py-2.5 text-right font-medium">Цена</th>
                  <th className="px-4 py-2.5 text-right font-medium">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((liquidation) => (
                  <tr
                    key={liquidation.id}
                    onClick={() => chooseLiquidation(liquidation)}
                    className="cursor-pointer border-t border-white/[0.045] text-[10px] transition hover:bg-white/[0.025]"
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-mono text-slate-500">{formatRelativeTime(liquidation.timestamp)}</div>
                      <div className="mt-0.5 font-mono text-[9px] text-slate-700">{formatTime(liquidation.timestamp)}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.05]">
                          <Coins className="h-3 w-3 text-slate-500" />
                        </span>
                        <span className="font-mono font-semibold text-slate-200">{liquidation.symbol}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone="amber">{liquidation.exchange}</Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={liquidation.side === "long" ? "red" : "green"}>
                        {liquidation.side === "long" ? "🔻 LONG" : "🟢 SHORT"}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                      {formatPrice(liquidation.price)}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2.5 text-right font-mono text-base font-semibold",
                        liquidation.side === "long" ? "text-terminal-red" : "text-terminal-green"
                      )}
                    >
                      {formatUsd(liquidation.usdValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="divide-y divide-white/[0.045] sm:hidden">
              {filtered.map((liquidation) => (
                <button
                  key={liquidation.id}
                  type="button"
                  onClick={() => chooseLiquidation(liquidation)}
                  className="w-full px-3 py-3 text-left"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05]">
                      <Coins className="h-4 w-4 text-slate-500" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate font-mono text-[11px] font-semibold text-slate-200">
                          {liquidation.symbol}
                        </span>
                        <Badge tone="amber">{liquidation.exchange}</Badge>
                        <Badge tone={liquidation.side === "long" ? "red" : "green"}>
                          {liquidation.side === "long" ? "🔻 LONG" : "🟢 SHORT"}
                        </Badge>
                      </div>
                      <div className="mt-1 font-mono text-[9px] text-slate-500">
                        {formatRelativeTime(liquidation.timestamp)} · {formatTime(liquidation.timestamp)} ·{" "}
                        {formatPrice(liquidation.price)}
                      </div>
                    </div>
                    <div
                      className={cn(
                        "shrink-0 font-mono text-base font-semibold",
                        liquidation.side === "long" ? "text-terminal-red" : "text-terminal-green"
                      )}
                    >
                      {formatUsd(liquidation.usdValue)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-3 py-2 text-[9px] text-slate-600 sm:px-4">
        <span className="flex items-center gap-1.5">
          <Flame className="h-3 w-3 text-terminal-amber" /> Каскады автоматически создают rebound-сигналы
        </span>
        <span>История: последние 500 событий</span>
      </div>
    </Card>
  );
}
