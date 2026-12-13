import { ArrowDownRight, ArrowUpRight, Clock3, Droplets, Gauge, Target } from "lucide-react";
import { Badge } from "../components-ui/badge";
import { formatDateTime, formatPercent, formatPrice } from "../lib/format";
import { minMaxStateLabel, readMinMaxSignalDetails } from "../lib/min-max";
import { strategyPresentation } from "../lib/strategy";
import { cn } from "../lib/utils";
import type { SignalStatus, TradingSignal } from "../types";

const statusPresentation: Record<SignalStatus, { label: string; className: string }> = {
  active: {
    label: "Активен",
    className: "bg-terminal-cyan/10 text-terminal-cyan"
  },
  breakeven_protected: {
    label: "BE",
    className: "bg-blue-400/10 text-blue-300"
  },
  tp1_hit: {
    label: "TP1",
    className: "bg-terminal-green/10 text-terminal-green"
  },
  tp2_hit: {
    label: "TP2",
    className: "bg-terminal-green/10 text-terminal-green"
  },
  sl_hit: {
    label: "SL",
    className: "bg-terminal-red/10 text-terminal-red"
  },
  expired: {
    label: "Истек",
    className: "bg-white/[0.06] text-slate-500"
  },
  closed_tp: {
    label: "TP",
    className: "bg-terminal-green/10 text-terminal-green"
  },
  closed_sl: {
    label: "SL",
    className: "bg-terminal-red/10 text-terminal-red"
  }
};

export function SignalCard({
  signal,
  selected,
  onClick
}: {
  signal: TradingSignal;
  selected: boolean;
  onClick: () => void;
}) {
  const isDump = signal.type === "dump";
  const riskDistance = Math.abs(signal.entryPrice - signal.stopLoss);
  const rewardDistance = Math.abs(signal.tp2 - signal.entryPrice);
  const averageRR = riskDistance > 0 ? rewardDistance / riskDistance : 0;
  const status = statusPresentation[signal.status];
  const strategy = strategyPresentation[signal.strategy];
  const minMax = signal.strategy === "min_max_liquidity_ob"
    ? readMinMaxSignalDetails(signal)
    : undefined;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "w-full rounded-xl border p-2.5 text-left transition",
        selected
          ? "border-terminal-cyan/35 bg-terminal-cyan/[0.07] shadow-glow"
          : "border-white/[0.06] bg-white/[0.018] hover:border-white/[0.12] hover:bg-white/[0.035]"
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
            isDump ? "bg-terminal-red/10 text-terminal-red" : "bg-terminal-green/10 text-terminal-green"
          )}
        >
          {isDump ? <ArrowDownRight className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-mono text-[11px] font-semibold text-white">{signal.symbol}</span>
            <Badge tone={isDump ? "red" : "green"} className="shrink-0 px-1.5 py-0.5 text-[8px] tracking-[0.06em]">
              {isDump ? "DUMP" : "PUMP"}
            </Badge>
          </div>
          <div className="mt-0.5 truncate text-[8px] uppercase tracking-[0.08em] text-slate-600">
            {signal.exchange} · {signal.timeframe} · {signal.mode}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={cn(
            "rounded-md border border-white/[0.07] px-1.5 py-0.5 text-[8px] font-semibold",
            status.className
          )}>
            {status.label}
          </span>
          <span className="font-mono text-[8px] text-slate-500">{signal.confidence}%</span>
        </div>
      </div>

      <div className="mt-1.5 min-w-0">
        <Badge tone="neutral" className={cn("max-w-full truncate px-1.5 py-0.5 text-[8px] tracking-[0.04em]", strategy.className)}>
          {strategy.label}
          {minMax ? ` · ${minMax.grade}` : ""}
        </Badge>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-terminal-950/45 p-1.5 font-mono">
        {[
          ["ENTRY", signal.entryPrice, "text-blue-300"],
          ["TP 1", signal.tp1, "text-terminal-green"],
          ["TP 2", signal.tp2, "text-terminal-green"],
          ["STOP", signal.stopLoss, "text-terminal-red"]
        ].map(([label, value, tone]) => (
          <div key={label} className="min-w-0">
            <div className="truncate text-[7px] text-slate-600">{label}</div>
            <div className={cn("mt-0.5 truncate text-[9px]", tone)}>{formatPrice(Number(value))}</div>
          </div>
        ))}
      </div>

      {minMax ? (
        <div className="mt-1.5 flex min-w-0 items-center gap-2 overflow-hidden text-[8px]">
          <span className="truncate font-semibold uppercase tracking-[0.08em] text-emerald-300">
            FSM {minMaxStateLabel(signal.status, minMax.fsmState)}
          </span>
          <span className="shrink-0 font-mono text-slate-500">
            R:R 1:{minMax.trade?.riskReward.toFixed(2) ?? averageRR.toFixed(2)}
          </span>
          {minMax.zone ? (
            <span className="shrink-0 font-mono text-slate-500">
              {minMax.zone.kind} {formatPrice(minMax.zone.price)}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="mt-1.5 flex min-w-0 items-center gap-2 overflow-hidden text-[8px] text-slate-500">
        <span className="flex shrink-0 items-center gap-1">
          <Droplets className="h-3 w-3" /> RVOL {signal.rvol.toFixed(1)}x
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Gauge className="h-3 w-3" /> BODY {signal.candleBodyRatio.toFixed(0)}%
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Target className="h-3 w-3" /> 1:{averageRR.toFixed(1)}
        </span>
        <span className="ml-auto flex min-w-0 items-center gap-1 truncate">
          <Clock3 className="h-3 w-3 shrink-0" />
          <span className="truncate">{formatDateTime(signal.createdAt)}</span>
        </span>
      </div>

      <div className="mt-1.5 flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[8px] text-slate-600">
          {status.label}
          {signal.status === "tp1_hit" || signal.status === "tp2_hit" ? ` · TP${signal.tpHit}` : ""}
          {Math.abs(signal.priceChangePercent) > 0 ? ` · Импульс ${formatPercent(signal.priceChangePercent)}` : ""}
        </span>
        {signal.status !== "active" ? (
          <span className="shrink-0 font-mono text-[8px] text-slate-600">
            MAE {signal.maePercent.toFixed(2)}% · MFE {signal.mfePercent.toFixed(2)}% · {Math.round(signal.durationMinutes)}m
          </span>
        ) : null}
      </div>
    </button>
  );
}
