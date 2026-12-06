import { Bell, BellOff, Volume2, VolumeX } from "lucide-react";
import { useState } from "react";
import { formatPrice } from "../lib/format";
import { strategyPresentation } from "../lib/strategy";
import { useTerminalStore } from "../stores/terminal-store";
import { Button } from "./button";

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const unread = useTerminalStore((state) => state.unread);
  const signals = useTerminalStore((state) => state.signals);
  const activeStrategies = useTerminalStore((state) => state.activeStrategies);
  const soundEnabled = useTerminalStore((state) => state.soundEnabled);
  const clearUnread = useTerminalStore((state) => state.clearUnread);
  const toggleSound = useTerminalStore((state) => state.toggleSound);

  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="sm"
        aria-label="Уведомления"
        onClick={() => {
          setOpen((value) => !value);
          clearUnread();
        }}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 ? (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-terminal-red px-1 text-[8px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Button>
      {open ? (
        <div className="absolute right-0 top-11 z-[80] w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-white/10 bg-terminal-850/95 p-3 shadow-panel backdrop-blur">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-white">Центр уведомлений</div>
            <Button variant="ghost" size="sm" onClick={toggleSound} aria-label="Звук">
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </Button>
          </div>
          <div className="mt-2 max-h-72 space-y-2 overflow-y-auto">
            {signals.filter((signal) => activeStrategies[signal.strategy]).slice(0, 8).map((signal) => (
              <div key={signal.id} className="rounded-lg bg-white/[0.035] p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold text-slate-200">{signal.symbol}</span>
                  <span className="text-[8px] font-semibold text-slate-500">
                    {strategyPresentation[signal.strategy].shortLabel}
                  </span>
                </div>
                <div className="mt-1 text-[9px] text-slate-500">
                  Entry {formatPrice(signal.entryPrice)} · SL {formatPrice(signal.stopLoss)} · TP1{" "}
                  {formatPrice(signal.tp1)}
                </div>
              </div>
            ))}
            {signals.length === 0 ? (
              <div className="flex h-28 items-center justify-center">
                <BellOff className="h-5 w-5 text-slate-700" />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
