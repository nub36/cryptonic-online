import { Activity, BellRing, Database, Settings2, SlidersHorizontal, Wifi, WifiOff } from "lucide-react";
import { useTerminalStore } from "../stores/terminal-store";
import { Button } from "./button";
import { NotificationBell } from "./notification-bell";

export function Header({ onOpenFilters }: { onOpenFilters: () => void }) {
  const connected = useTerminalStore((state) => state.connected);
  const markets = useTerminalStore((state) => state.markets);
  const setSettingsOpen = useTerminalStore((state) => state.setSettingsOpen);

  return (
    <header className="sticky top-0 z-[80] overflow-visible border-b border-white/[0.07] bg-terminal-950/95 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-[1800px] items-center justify-between gap-2 px-3 sm:h-16 sm:px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-terminal-cyan/25 bg-terminal-cyan/10 shadow-glow sm:h-9 sm:w-9">
            <Activity className="h-4 w-4 text-terminal-cyan sm:h-5 sm:w-5" />
            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-terminal-950 bg-terminal-green" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-bold uppercase tracking-[0.18em] text-white sm:tracking-[0.22em]">
                Cryptonic
              </h1>
              <span className="hidden rounded border border-terminal-amber/20 bg-terminal-amber/10 px-1.5 py-0.5 text-[7px] font-bold uppercase tracking-[0.16em] text-terminal-amber sm:inline-block">
                Pro Terminal
              </span>
            </div>
            <div className="hidden mt-0.5 text-[8px] uppercase tracking-[0.18em] text-slate-600 sm:block">
              Crypto intelligence · pump / dump · liquidations
            </div>
          </div>
        </div>

        <div className="hidden items-center gap-5 text-[9px] uppercase tracking-[0.12em] text-slate-600 xl:flex">
          <div className="flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-terminal-cyan" />
            <span>Markets</span>
            <span className="font-mono text-xs text-slate-300">{markets.length || "—"}</span>
          </div>
          <div className="flex items-center gap-2">
            <BellRing className="h-3.5 w-3.5 text-terminal-amber" />
            <span>Signal engine</span>
            <span className="text-terminal-green">ONLINE</span>
          </div>
          <div className={`flex items-center gap-2 ${connected ? "text-terminal-green" : "text-terminal-red"}`}>
            {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span>{connected ? "Realtime connected" : "Reconnecting"}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <NotificationBell />
          <Button
            variant="ghost"
            size="sm"
            className="sm:hidden"
            onClick={onOpenFilters}
            aria-label="Фильтры рынка"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="hidden sm:inline-flex"
            onClick={() => setSettingsOpen(true)}
            aria-label="Настройки"
          >
            <Settings2 className="h-4 w-4" />
          </Button>
          <Button variant="primary" size="sm" className="ml-1 hidden sm:inline-flex">
            <Activity className="h-3.5 w-3.5" />
            Live Analytics
          </Button>
        </div>
      </div>
    </header>
  );
}
