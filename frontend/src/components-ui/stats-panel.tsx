import {
  Activity,
  BarChart3,
  Download,
  Gauge,
  Percent,
  Target,
  TrendingUp,
  Trophy,
  Zap
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { apiDownload, apiGet } from "../lib/api";
import { strategyPresentation } from "../lib/strategy";
import { useTerminalStore } from "../stores/terminal-store";
import type { SignalStats, SignalStrategy, SignalType, TradingMode } from "../types";
import { Button } from "./button";
import { SegmentedControl } from "./segmented-control";

type SignalFilter = SignalType | "all";
type ModeFilter = TradingMode | "all";
type StrategyFilter = SignalStrategy | "all";

function buildFilterQuery(
  type: SignalFilter,
  mode: ModeFilter,
  strategy: StrategyFilter,
  from: string,
  to: string
): string {
  const params = new URLSearchParams();
  if (type !== "all") params.set("type", type);
  if (mode !== "all") params.set("mode", mode);
  if (strategy !== "all") params.set("strategy", strategy);
  if (from) params.set("from", `${from}T00:00:00.000Z`);
  if (to) params.set("to", `${to}T23:59:59.999Z`);
  return params.toString();
}

export function StatsPanel() {
  const stats = useTerminalStore((state) => state.stats);
  const signals = useTerminalStore((state) => state.signals);
  const setStats = useTerminalStore((state) => state.setStats);
  const [type, setType] = useState<SignalFilter>("all");
  const [mode, setMode] = useState<ModeFilter>("all");
  const [strategy, setStrategy] = useState<StrategyFilter>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const filterQuery = useMemo(() => buildFilterQuery(type, mode, strategy, from, to), [type, mode, strategy, from, to]);

  useEffect(() => {
    const query = filterQuery ? `?${filterQuery}` : "";
    void apiGet<SignalStats>(`/api/stats${query}`).then(setStats).catch(() => undefined);
  }, [filterQuery, signals.length, setStats]);

  const exportCsv = async () => {
    setExporting(true);
    setExportError("");
    try {
      const query = filterQuery ? `&${filterQuery}` : "";
      await apiDownload(
        `/api/signals/export?format=csv${query}`,
        "cryptonic-signals.csv"
      );
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Не удалось экспортировать CSV");
    } finally {
      setExporting(false);
    }
  };

  const metrics = [
    {
      label: "Win Rate",
      value: `${stats.winRate.toFixed(1)}%`,
      icon: Trophy,
      tone: "text-terminal-green"
    },
    {
      label: "Average R:R",
      value: `1:${stats.averageRR.toFixed(2)}`,
      icon: Target,
      tone: "text-terminal-cyan"
    },
    {
      label: "Average MAE",
      value: `${stats.averageMaePercent.toFixed(2)}%`,
      icon: Gauge,
      tone: "text-terminal-red"
    },
    {
      label: "Average MFE",
      value: `${stats.averageMfePercent.toFixed(2)}%`,
      icon: TrendingUp,
      tone: "text-terminal-green"
    },
    {
      label: "PnL за период",
      value: `${stats.pnlPercent > 0 ? "+" : ""}${stats.pnlPercent.toFixed(2)}%`,
      icon: Percent,
      tone: stats.pnlPercent >= 0 ? "text-terminal-green" : "text-terminal-red"
    },
    {
      label: "Profit Factor",
      value: stats.profitFactor >= 999 ? "∞" : stats.profitFactor.toFixed(2),
      icon: Target,
      tone: stats.profitFactor >= 1 ? "text-terminal-green" : "text-terminal-red"
    },
    {
      label: "TP / SL",
      value: `${stats.wins} / ${stats.losses}`,
      icon: Target,
      tone: "text-blue-300"
    },
    {
      label: "Всего сигналов",
      value: stats.total.toString(),
      icon: BarChart3,
      tone: "text-terminal-cyan"
    },
    {
      label: "Активных",
      value: stats.active.toString(),
      icon: Zap,
      tone: "text-terminal-amber"
    }
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Calibration dataset
          </div>
          <div className="mt-1 text-xs text-slate-400">Статистика и телеметрия сигналов</div>
        </div>
        <Button size="sm" variant="primary" onClick={() => void exportCsv()} disabled={exporting}>
          <Download className="h-3.5 w-3.5" />
          {exporting ? "Экспорт…" : "Экспорт в CSV"}
        </Button>
      </div>

      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-white/[0.018] p-3">
        <SegmentedControl<SignalFilter>
          value={type}
          options={[
            { value: "all", label: "Все" },
            { value: "pump", label: "Памп" },
            { value: "dump", label: "Дамп" }
          ]}
          onChange={setType}
        />
        <SegmentedControl<ModeFilter>
          value={mode}
          options={[
            { value: "all", label: "Все режимы" },
            { value: "scalp", label: "Скальп" },
            { value: "swing", label: "Свинг" }
          ]}
          onChange={setMode}
        />
        <SegmentedControl<StrategyFilter>
          className="grid grid-cols-2 gap-1 sm:grid-cols-4"
          value={strategy}
          options={[
            { value: "all", label: "Все стратегии" },
            { value: "smc_sniper", label: strategyPresentation.smc_sniper.label },
            { value: "bollinger_breakout", label: strategyPresentation.bollinger_breakout.label },
            { value: "liquidation_reversal", label: strategyPresentation.liquidation_reversal.label },
            { value: "min_max_liquidity_ob", label: strategyPresentation.min_max_liquidity_ob.label }
          ]}
          onChange={setStrategy}
        />
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[9px] uppercase tracking-[0.12em] text-slate-600">Дата от</span>
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-terminal-950 px-2 font-mono text-[10px] text-slate-300 outline-none focus:border-terminal-cyan/50"
            />
          </label>
          <label className="block">
            <span className="text-[9px] uppercase tracking-[0.12em] text-slate-600">Дата до</span>
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-white/10 bg-terminal-950 px-2 font-mono text-[10px] text-slate-300 outline-none focus:border-terminal-cyan/50"
            />
          </label>
        </div>
        {exportError ? (
          <div className="rounded-lg border border-terminal-red/20 bg-terminal-red/[0.07] px-3 py-2 text-[10px] text-terminal-red">
            {exportError}
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-white/[0.07] bg-gradient-to-br from-terminal-cyan/[0.07] to-transparent p-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              Strategy performance
            </div>
            <div className="mt-2 text-3xl font-semibold text-white">
              {stats.winRate.toFixed(1)}
              <span className="ml-1 text-base text-slate-500">% win rate</span>
            </div>
          </div>
          <Trophy className="h-8 w-8 text-terminal-amber" />
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-terminal-cyan to-terminal-green"
            style={{ width: `${Math.min(stats.winRate, 100)}%` }}
          />
        </div>
        <div className="mt-2 flex justify-between text-[9px] text-slate-600">
          <span>Решено по TP: {stats.wins}</span>
          <span>Решено по SL: {stats.losses}</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div key={metric.label} className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[9px] uppercase tracking-[0.12em] text-slate-600">{metric.label}</span>
                <Icon className={`h-3.5 w-3.5 shrink-0 ${metric.tone}`} />
              </div>
              <div className={`mt-2 truncate font-mono text-lg font-semibold ${metric.tone}`}>
                {metric.value}
              </div>
            </div>
          );
        })}
      </div>

      <div className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-3 text-[9px] leading-relaxed text-slate-600">
        MAE показывает максимальную просадку против входа, MFE максимальное движение в профит.
        PnL считается консервативно от TP1/SL без кредитного плеча. Win Rate учитывает завершённые
        сигналы. Данные предназначены для калибровки и не являются инвестиционной рекомендацией.
      </div>
    </div>
  );
}
