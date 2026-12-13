import { Check, Minus } from "lucide-react";
import { strategyPresentation } from "../lib/strategy";
import { useTerminalStore } from "../stores/terminal-store";
import type { SignalStrategy } from "../types";

const strategyKeys = Object.keys(strategyPresentation) as SignalStrategy[];

export function StrategyToggles({ compact = false }: { compact?: boolean }) {
  const activeStrategies = useTerminalStore((state) => state.activeStrategies);
  const setStrategyEnabled = useTerminalStore((state) => state.setStrategyEnabled);

  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <div>
          <div className="text-xs font-semibold text-white">Стратегии</div>
          <div className="mt-1 text-[9px] text-slate-600">
            Сигналы отключённых стратегий скрываются из UI и звуковых уведомлений.
          </div>
        </div>
        <span className="text-[9px] uppercase tracking-[0.12em] text-slate-600">Local</span>
      </div>
      <div className={compact ? "grid grid-cols-1 gap-1.5 sm:grid-cols-2" : "space-y-2"}>
        {strategyKeys.map((strategy) => {
          const presentation = strategyPresentation[strategy];
          const enabled = activeStrategies[strategy];
          return (
            <button
              key={strategy}
              type="button"
              role="switch"
              aria-checked={enabled}
              onClick={() => setStrategyEnabled(strategy, !enabled)}
              className={`flex w-full items-center justify-between gap-2 rounded-xl border text-left transition ${
                compact ? "p-2" : "p-3"
              } ${
                enabled
                  ? `${presentation.className} border`
                  : "border-white/[0.07] bg-white/[0.015] text-slate-600"
              }`}
            >
                <span className={compact ? "min-w-0 truncate text-[9px] font-semibold" : "min-w-0 text-[10px] font-semibold"}>
                  {compact ? presentation.shortLabel : presentation.label}
                </span>
              <span
                className={`flex shrink-0 items-center rounded-full p-0.5 transition ${
                  compact ? "h-4 w-7" : "h-5 w-9"
                } ${
                  enabled ? "bg-white/20" : "bg-white/[0.08]"
                }`}
              >
                <span
                  className={`flex items-center justify-center rounded-full transition ${
                    compact ? "h-3 w-3" : "h-4 w-4"
                  } ${
                    enabled ? "translate-x-4 bg-white text-slate-900" : "translate-x-0 bg-slate-700 text-slate-500"
                  }`}
                >
                  {enabled ? <Check className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} /> : <Minus className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
