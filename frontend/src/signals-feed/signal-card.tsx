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
    label: "BREAKEVEN_PROTECTED",
    className: "bg-blue-400/10 text-blue-300"
  },
  tp1_hit: {
    label: "TP1 достигнут",
    className: "bg-terminal-green/10 text-terminal-green"
  },
  tp2_hit: {
    label: "TP2 достигнут",
    className: "bg-terminal-green/10 text-terminal-green"
  },
  sl_hit: {
    label: "Stop Loss",
    className: "bg-terminal-red/10 text-terminal-red"
  },
  expired: {
    label: "Истек",
    className: "bg-white/[0.06] text-slate-500"
  },
  closed_tp: {
    label: "Закрыт по TP",
    className: "bg-terminal-green/10 text-terminal-green"
  },
  closed_sl: {
    label: "Выбит по SL",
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
        "w-full rounded-xl border p-3 text-left transition",
        selected
          ? "border-terminal-cyan/35 bg-terminal-cyan/[0.07] shadow-glow"
          : "border-white/[0.06] bg-white/[0.018] hover:border-white/[0.12] hover:bg-white/[0.035]"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                isDump ? "bg-terminal-red/10 text-terminal-red" : "bg-terminal-green/10 text-terminal-green"
              )}
            >
              {isDump ? <ArrowDownRight className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
            </span>
            <div className="min-w-0">
              <div className="truncate font-mono text-xs font-semibold text-white">{signal.symbol}</div>
              <div className="mt-0.5 truncate text-[9px] uppercase tracking-[0.12em] text-slate-600">
                {signal.exchange} · {signal.timeframe} · {signal.mode}
              </div>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Badge tone={isDump ? "red" : "green"}>{isDump ? "Dump" : "Pump"}</Badge>
          <span className="font-mono text-[9px] text-slate-500">{signal.confidence}% confidence</span>
        </div>
      </div>

      <div className="mt-2">
        <Badge tone="neutral" className={strategy.className}>
          {strategy.label}
          {minMax ? ` · ${minMax.grade}` : ""}
        </Badge>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-terminal-950/45 p-2 font-mono text-[9px] sm:grid-cols-4">
        <div>
          <div className="text-slate-600">ENTRY</div>
          <div className="mt-0.5 text-blue-300">{formatPrice(signal.entryPrice)}</div>
        </div>
        <div>
          <div className="text-slate-600">TP 1</div>
          <div className="mt-0.5 text-terminal-green">{formatPrice(signal.tp1)}</div>
        </div>
        <div>
          <div className="text-slate-600">TP 2</div>
          <div className="mt-0.5 text-terminal-green">{formatPrice(signal.tp2)}</div>
        </div>
        <div>
          <div className="text-slate-600">STOP</div>
          <div className="mt-0.5 text-terminal-red">{formatPrice(signal.stopLoss)}</div>
        </div>
      </div>

      {minMax ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-400/15 bg-emerald-400/[0.04] px-2.5 py-2 text-[9px]">
          <span className="font-semibold uppercase tracking-[0.12em] text-emerald-300">
            FSM {minMaxStateLabel(signal.status, minMax.fsmState)}
          </span>
          <span className="font-mono text-slate-500">
            R:R 1:{minMax.trade?.riskReward.toFixed(2) ?? averageRR.toFixed(2)}
          </span>
          {minMax.zone ? (
            <span className="font-mono text-slate-500">
              {minMax.zone.kind} {formatPrice(minMax.zone.price)}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[9px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1">
            <Droplets className="h-3 w-3" /> RVOL {signal.rvol.toFixed(1)}x
          </span>
          <span className="flex items-center gap-1">
            <Gauge className="h-3 w-3" /> BODY {signal.candleBodyRatio.toFixed(0)}%
          </span>
          <span className="flex items-center gap-1">
            <Target className="h-3 w-3" /> R:R 1:{averageRR.toFixed(1)}
          </span>
        </div>
        <span className="flex items-center gap-1">
          <Clock3 className="h-3 w-3" /> {formatDateTime(signal.createdAt)}
        </span>
      </div>

      <div
        className={cn(
          "mt-2 rounded-md px-2 py-1 text-center text-[9px] font-semibold uppercase tracking-[0.12em]",
          status.className
        )}
      >
        {status.label}
        {signal.status === "tp1_hit" || signal.status === "tp2_hit" ? ` · TP${signal.tpHit}` : ""}
      </div>

        {signal.status !== "active" ? (
        <div className="mt-2 grid grid-cols-3 gap-2 text-center font-mono text-[9px] text-slate-600">
          <span>MAE {signal.maePercent.toFixed(2)}%</span>
          <span>MFE {signal.mfePercent.toFixed(2)}%</span>
          <span>{Math.round(signal.durationMinutes)} min</span>
        </div>
      ) : null}

      {Math.abs(signal.priceChangePercent) > 0 ? (
        <div className="mt-2 text-right text-[9px] text-slate-600">
          Импульс {formatPercent(signal.priceChangePercent)}
        </div>
      ) : null}
    </button>
  );
}
