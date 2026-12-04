import { Activity, BellRing, Database, Settings2, Wifi, WifiOff } from "lucide-react";
import { useTerminalStore } from "../stores/terminal-store";
import { Button } from "./button";
import { NotificationBell } from "./notification-bell";

export function Header() {
  const connected = useTerminalStore((state) => state.connected);
  const markets = useTerminalStore((state) => state.markets);
  const setSettingsOpen = useTerminalStore((state) => state.setSettingsOpen);
  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-terminal-950/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1800px] items-center justify-between px-4 lg:px-6">
        <div className="flex items-center gap-3">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-terminal-cyan/25 bg-terminal-cyan/10 shadow-glow">
            <Activity className="h-5 w-5 text-terminal-cyan" />
            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-terminal-950 bg-terminal-green" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold uppercase tracking-[0.22em] text-white">Cryptonic</h1>
              <span className="rounded border border-terminal-amber/20 bg-terminal-amber/10 px-1.5 py-0.5 text-[7px] font-bold uppercase tracking-[0.16em] text-terminal-amber">
                Pro Terminal
              </span>
            </div>
            <div className="mt-0.5 text-[8px] uppercase tracking-[0.18em] text-slate-600">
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

        <div className="flex items-center gap-1">
          <NotificationBell />
          <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(true)} aria-label="Настройки">
            <Settings2 className="h-4 w-4" />
          </Button>
          <Button variant="primary" size="sm" className="ml-2 hidden sm:inline-flex">
            <Activity className="h-3.5 w-3.5" />
            Live Analytics
          </Button>
        </div>
      </div>
    </header>
  );
}
