import { Activity, Clock3, Droplets, Gauge, Sparkles } from "lucide-react";
import { Badge } from "../components-ui/badge";
import { formatCompactUsd, formatDateTime, formatPercent, formatPrice } from "../lib/format";
import { marketEventLabel, marketEventTone } from "../lib/strategy";
import type { MarketEvent } from "../types";

export function MarketEventCard({
  event,
  onClick
}: {
  event: MarketEvent;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-xl border border-white/[0.06] bg-white/[0.018] p-3 text-left transition hover:border-white/[0.12] hover:bg-white/[0.035]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-terminal-cyan/10 text-terminal-cyan">
            <Activity className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-mono text-xs font-semibold text-white">{event.symbol}</div>
            <div className="mt-0.5 truncate text-[9px] uppercase tracking-[0.12em] text-slate-600">
              {event.exchange} · classifier
            </div>
          </div>
        </div>
        <Badge tone={marketEventTone(event.eventType)}>{marketEventLabel(event.eventType)}</Badge>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-terminal-950/45 p-2 font-mono text-[9px] sm:grid-cols-4">
        <div>
          <div className="text-slate-600">PRICE</div>
          <div className="mt-0.5 text-slate-200">{formatPrice(event.price)}</div>
        </div>
        <div>
          <div className="text-slate-600">MOVE</div>
          <div className={`mt-0.5 font-semibold ${event.returnPercent >= 0 ? "text-terminal-green" : "text-terminal-red"}`}>
            {formatPercent(event.returnPercent)}
          </div>
        </div>
        <div>
          <div className="text-slate-600">RVOL</div>
          <div className="mt-0.5 text-terminal-cyan">{event.rvol.toFixed(2)}x</div>
        </div>
        <div>
          <div className="text-slate-600">SCORE</div>
          <div className="mt-0.5 text-terminal-amber">{event.score.toFixed(0)}/100</div>
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[9px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1">
            <Droplets className="h-3 w-3" /> {formatCompactUsd(event.quoteVolumeWindowUsdt)}
          </span>
          <span className="flex items-center gap-1">
            <Gauge className="h-3 w-3" /> Buy {(event.buyRatio * 100).toFixed(0)}%
          </span>
          {event.hasLiquidation ? (
            <span className="flex items-center gap-1 text-terminal-amber">
              <Sparkles className="h-3 w-3" /> Liq fuel
            </span>
          ) : null}
        </div>
        <span className="flex items-center gap-1">
          <Clock3 className="h-3 w-3" /> {formatDateTime(event.createdAt)}
        </span>
      </div>
      <div className="mt-2 rounded-md border border-white/[0.05] bg-white/[0.02] px-2 py-1 text-[9px] text-slate-500">
        {event.note} · pre-1H {formatPercent(event.preReturn1hPercent)}
      </div>
    </button>
  );
}
