import { ArrowDownRight, ArrowUpRight, Clock3, Droplets, Target } from "lucide-react";
import { Badge } from "../components-ui/badge";
import { formatDateTime, formatPercent, formatPrice } from "../lib/format";
import { cn } from "../lib/utils";
import type { TradingSignal } from "../types";

export function SignalCard({
  signal,
  selected,
  onClick
}: {
  signal: TradingSignal;
  selected: boolean;
  onClick: () => void;
}) {
  const isDump = signal.direction === "dump";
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
        <div>
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-lg",
                isDump ? "bg-terminal-red/10 text-terminal-red" : "bg-terminal-green/10 text-terminal-green"
              )}
            >
              {isDump ? <ArrowDownRight className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
            </span>
            <div>
              <div className="font-mono text-xs font-semibold text-white">{signal.symbol}</div>
              <div className="mt-0.5 text-[9px] uppercase tracking-[0.15em] text-slate-600">
                {signal.exchange} · {signal.timeframe}
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={isDump ? "red" : "green"}>{isDump ? "Dump" : "Pump"}</Badge>
          <span className="font-mono text-[10px] text-slate-500">{signal.confidence}% confidence</span>
        </div>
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
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[9px] text-slate-500">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <Droplets className="h-3 w-3" /> VOL {signal.volumeRatio.toFixed(1)}x
          </span>
          <span className="flex items-center gap-1">
            <Target className="h-3 w-3" /> R:R 1:{signal.direction === "dump" ? "2.0" : "2.0"}
          </span>
        </div>
        <span className="flex items-center gap-1">
          <Clock3 className="h-3 w-3" /> {formatDateTime(signal.createdAt)}
        </span>
      </div>
      {signal.status !== "active" ? (
        <div
          className={cn(
            "mt-2 rounded-md px-2 py-1 text-center text-[9px] font-semibold uppercase tracking-[0.12em]",
            signal.status === "closed_tp"
              ? "bg-terminal-green/10 text-terminal-green"
              : "bg-terminal-red/10 text-terminal-red"
          )}
        >
          {signal.status === "closed_tp" ? `Закрыт по TP${signal.tpHit || 1}` : "Выбит по SL"}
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
