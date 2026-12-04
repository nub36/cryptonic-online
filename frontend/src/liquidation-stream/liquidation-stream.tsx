import { Droplets, Flame, Radio } from "lucide-react";
import { Badge } from "../components-ui/badge";
import { Card, PanelHeader } from "../components-ui/card";
import { formatCompactUsd, formatPrice, formatTime } from "../lib/format";
import { cn } from "../lib/utils";
import { useTerminalStore } from "../stores/terminal-store";

export function LiquidationStream() {
  const liquidations = useTerminalStore((state) => state.liquidations);
  const selectMarket = useTerminalStore((state) => state.selectMarket);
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
      <div className="max-h-[360px] overflow-auto">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-terminal-900 text-[9px] uppercase tracking-[0.12em] text-slate-600">
            <tr>
              <th className="px-4 py-2.5 font-medium">Время</th>
              <th className="px-3 py-2.5 font-medium">Монета</th>
              <th className="px-3 py-2.5 font-medium">Биржа</th>
              <th className="px-3 py-2.5 font-medium">Сторона</th>
              <th className="px-3 py-2.5 text-right font-medium">Цена</th>
              <th className="px-3 py-2.5 text-right font-medium">Объём</th>
              <th className="px-4 py-2.5 text-right font-medium">Сила</th>
            </tr>
          </thead>
          <tbody>
            {liquidations.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <div className="flex h-40 flex-col items-center justify-center text-slate-600">
                    <Droplets className="h-7 w-7" />
                    <div className="mt-2 text-[10px]">Ожидание публичных потоков ликвидаций…</div>
                  </div>
                </td>
              </tr>
            ) : (
              liquidations.map((liquidation) => (
                <tr
                  key={liquidation.id}
                  onClick={() =>
                    selectMarket({
                      exchange: "binance",
                      symbol: liquidation.symbol,
                      timeframe: "1m"
                    })
                  }
                  className="cursor-pointer border-t border-white/[0.045] text-[10px] transition hover:bg-white/[0.025]"
                >
                  <td className="px-4 py-2.5 font-mono text-slate-600">{formatTime(liquidation.createdAt)}</td>
                  <td className="px-3 py-2.5 font-mono font-semibold text-slate-200">{liquidation.symbol}</td>
                  <td className="px-3 py-2.5">
                    <Badge>{liquidation.exchange}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={liquidation.side === "long" ? "red" : "green"}>
                      {liquidation.side === "long" ? "Long liq" : "Short liq"}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                    {formatPrice(liquidation.price)}
                  </td>
                  <td
                    className={cn(
                      "px-3 py-2.5 text-right font-mono font-semibold",
                      liquidation.side === "long" ? "text-terminal-red" : "text-terminal-green"
                    )}
                  >
                    {formatCompactUsd(liquidation.notionalUsdt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="ml-auto flex h-1.5 w-20 overflow-hidden rounded-full bg-white/[0.05]">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          liquidation.side === "long" ? "bg-terminal-red" : "bg-terminal-green"
                        )}
                        style={{ width: `${Math.min(100, (liquidation.notionalUsdt / 1_000_000) * 100 + 12)}%` }}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-2 text-[9px] text-slate-600">
        <span className="flex items-center gap-1.5">
          <Flame className="h-3 w-3 text-terminal-amber" /> Каскады автоматически создают rebound-сигналы
        </span>
        <span>Порог фильтра задаётся в настройках</span>
      </div>
    </Card>
  );
}
