import { Check, Minus } from "lucide-react";
import { strategyPresentation } from "../lib/strategy";
import { useTerminalStore } from "../stores/terminal-store";
import type { SignalStrategy } from "../types";

const strategyKeys = Object.keys(strategyPresentation) as SignalStrategy[];

export function StrategyToggles() {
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
      <div className="space-y-2">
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
              className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left transition ${
                enabled
                  ? `${presentation.className} border`
                  : "border-white/[0.07] bg-white/[0.015] text-slate-600"
              }`}
            >
              <span className="min-w-0 text-[10px] font-semibold">{presentation.label}</span>
              <span
                className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition ${
                  enabled ? "bg-white/20" : "bg-white/[0.08]"
                }`}
              >
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-full transition ${
                    enabled ? "translate-x-4 bg-white text-slate-900" : "translate-x-0 bg-slate-700 text-slate-500"
                  }`}
                >
                  {enabled ? <Check className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
