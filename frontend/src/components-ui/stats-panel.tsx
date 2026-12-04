import { BarChart3, Percent, Target, TrendingUp, Trophy, Zap } from "lucide-react";
import { useEffect } from "react";
import { apiGet } from "../lib/api";
import { useTerminalStore } from "../stores/terminal-store";
import type { SignalStats } from "../types";

export function StatsPanel() {
  const stats = useTerminalStore((state) => state.stats);
  const signals = useTerminalStore((state) => state.signals);
  const setStats = useTerminalStore((state) => state.setStats);

  useEffect(() => {
    void apiGet<SignalStats>("/api/stats").then(setStats).catch(() => undefined);
  }, [signals.length, setStats]);

  const metrics = [
    { label: "Всего сигналов", value: stats.total.toString(), icon: BarChart3, tone: "text-terminal-cyan" },
    { label: "Активных", value: stats.active.toString(), icon: Zap, tone: "text-terminal-amber" },
    { label: "Win Rate", value: `${stats.winRate.toFixed(1)}%`, icon: Trophy, tone: "text-terminal-green" },
    { label: "TP / SL", value: `${stats.wins} / ${stats.losses}`, icon: Target, tone: "text-blue-300" },
    { label: "PnL", value: `${stats.pnlPercent > 0 ? "+" : ""}${stats.pnlPercent.toFixed(2)}%`, icon: TrendingUp, tone: stats.pnlPercent >= 0 ? "text-terminal-green" : "text-terminal-red" },
    { label: "Average R:R", value: `1:${stats.averageRR.toFixed(1)}`, icon: Percent, tone: "text-terminal-cyan" }
  ];

  return (
    <div className="space-y-3">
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
          <span>Закрыто по TP: {stats.wins}</span>
          <span>Закрыто по SL: {stats.losses}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div key={metric.label} className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[9px] uppercase tracking-[0.12em] text-slate-600">{metric.label}</span>
                <Icon className={`h-3.5 w-3.5 ${metric.tone}`} />
              </div>
              <div className={`mt-2 font-mono text-lg font-semibold ${metric.tone}`}>{metric.value}</div>
            </div>
          );
        })}
      </div>
      <div className="rounded-xl border border-white/[0.06] bg-white/[0.018] p-3 text-[9px] leading-relaxed text-slate-600">
        PnL рассчитывается консервативно от TP1/SL без кредитного плеча. Win Rate учитывает только
        завершённые сигналы. Данные предназначены для анализа и не являются индивидуальной инвестиционной рекомендацией.
      </div>
    </div>
  );
}
