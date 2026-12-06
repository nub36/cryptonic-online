import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BellOff,
  Check,
  Clock3,
  Coins,
  Droplets,
  Trash2,
  Volume2,
  VolumeX
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatPrice, formatRelativeTime, formatUsd } from "../lib/format";
import { buildNotificationItems, liquidationUsdValue } from "../lib/notifications";
import { playNotificationSound, unlockAudio } from "../lib/notification-sound";
import { strategyPresentation } from "../lib/strategy";
import { cn } from "../lib/utils";
import { useTerminalStore } from "../stores/terminal-store";
import type { ExchangeName, NotificationItem } from "../types";
import { Badge } from "./badge";
import { Button } from "./button";
import { PushNotificationControl } from "./push-notification-control";

function notificationExchange(exchange: string): ExchangeName {
  const normalized = exchange.toLowerCase();
  if (normalized.includes("kucoin")) return "kucoin";
  if (normalized.includes("gate")) return "gateio";
  if (normalized.includes("bingx")) return "bingx";
  return "binance";
}

function NotificationRow({
  item,
  onSelect
}: {
  item: NotificationItem;
  onSelect: (item: NotificationItem) => void;
}) {
  if (item.type === "signal") {
    const signal = item.signal;
    const presentation = strategyPresentation[signal.strategy];
    return (
      <button
        type="button"
        onClick={() => onSelect(item)}
        className="w-full cursor-pointer rounded-xl border border-white/[0.06] bg-white/[0.018] p-3 text-left transition hover:border-white/[0.13] hover:bg-white/[0.04]"
      >
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Badge tone="neutral" className={presentation.className}>
                {presentation.shortLabel}
              </Badge>
              <Badge tone={signal.type === "dump" ? "red" : "green"}>
                {signal.type === "dump" ? "Dump" : "Pump"}
              </Badge>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                  signal.type === "dump"
                    ? "bg-terminal-red/10 text-terminal-red"
                    : "bg-terminal-green/10 text-terminal-green"
                )}
              >
                {signal.type === "dump" ? (
                  <ArrowDownRight className="h-4 w-4" />
                ) : (
                  <ArrowUpRight className="h-4 w-4" />
                )}
              </span>
              <div className="min-w-0">
                <div className="truncate font-mono text-xs font-semibold text-white">{signal.symbol}</div>
                <div className="text-[9px] uppercase tracking-[0.11em] text-slate-600">
                  {signal.exchange} · {signal.timeframe}
                </div>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1 text-[9px] text-slate-600">
            <Clock3 className="h-3 w-3" />
            {formatRelativeTime(item.createdAt)}
          </div>
        </div>
        <div className="mt-2.5 grid grid-cols-4 gap-1.5 rounded-lg bg-terminal-950/45 p-2 font-mono text-[8px]">
          <div>
            <div className="text-slate-600">ENTRY</div>
            <div className="mt-0.5 truncate text-blue-300">{formatPrice(signal.entryPrice)}</div>
          </div>
          <div>
            <div className="text-slate-600">TP1</div>
            <div className="mt-0.5 truncate text-terminal-green">{formatPrice(signal.tp1)}</div>
          </div>
          <div>
            <div className="text-slate-600">TP2</div>
            <div className="mt-0.5 truncate text-terminal-green">{formatPrice(signal.tp2)}</div>
          </div>
          <div>
            <div className="text-slate-600">SL</div>
            <div className="mt-0.5 truncate text-terminal-red">{formatPrice(signal.stopLoss)}</div>
          </div>
        </div>
      </button>
    );
  }

  const liquidation = item.liquidation;
  return (
    <button
      type="button"
      onClick={() => onSelect(item)}
      className="w-full cursor-pointer rounded-xl border border-white/[0.06] bg-white/[0.018] p-3 text-left transition hover:border-white/[0.13] hover:bg-white/[0.04]"
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
            liquidation.side === "long"
              ? "bg-terminal-red/10 text-terminal-red"
              : "bg-terminal-green/10 text-terminal-green"
          )}
        >
          <Droplets className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate font-mono text-xs font-semibold text-white">{liquidation.symbol}</span>
            <Badge tone="amber">{liquidation.exchange}</Badge>
            <Badge tone={liquidation.side === "long" ? "red" : "green"}>
              {liquidation.side === "long" ? "🔻 LONG REKT" : "🟢 SHORT REKT"}
            </Badge>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[9px] text-slate-600">
            <Coins className="h-3 w-3" />
            <span className="font-mono">{formatPrice(liquidation.price)}</span>
            <span>·</span>
            <Clock3 className="h-3 w-3" />
            {formatRelativeTime(item.createdAt)}
          </div>
        </div>
        <div
          className={cn(
            "shrink-0 font-mono text-base font-semibold",
            liquidation.side === "long" ? "text-terminal-red" : "text-terminal-green"
          )}
        >
          {formatUsd(liquidationUsdValue(liquidation))}
        </div>
      </div>
    </button>
  );
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const lastActivationRef = useRef(0);
  const unread = useTerminalStore((state) => state.unread);
  const signals = useTerminalStore((state) => state.signals);
  const liquidations = useTerminalStore((state) => state.liquidations);
  const activeStrategies = useTerminalStore((state) => state.activeStrategies);
  const notificationsClearedAt = useTerminalStore((state) => state.notificationsClearedAt);
  const soundEnabled = useTerminalStore((state) => state.soundEnabled);
  const clearUnread = useTerminalStore((state) => state.clearUnread);
  const clearNotifications = useTerminalStore((state) => state.clearNotifications);
  const toggleSound = useTerminalStore((state) => state.toggleSound);
  const selectMarket = useTerminalStore((state) => state.selectMarket);

  const notifications = useMemo(
    () =>
      buildNotificationItems({
        signals,
        liquidations,
        activeStrategies,
        clearedAt: notificationsClearedAt,
        limit: 30
      }),
    [activeStrategies, liquidations, notificationsClearedAt, signals]
  );

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  const activateBell = () => {
    const now = Date.now();
    if (now - lastActivationRef.current < 350) return;
    lastActivationRef.current = now;
    setOpen((value) => {
      const next = !value;
      if (next) clearUnread();
      return next;
    });
  };

  const closePanel = () => {
    lastActivationRef.current = Date.now();
    setOpen(false);
  };

  const handleSoundToggle = () => {
    if (!soundEnabled) unlockAudio();
    toggleSound();
  };

  const handleTestSound = () => {
    unlockAudio();
    playNotificationSound("success");
  };

  const handleSelect = (item: NotificationItem) => {
    if (item.type === "signal") {
      selectMarket({
        exchange: item.signal.exchange,
        symbol: item.signal.symbol,
        timeframe: item.signal.timeframe,
        signalId: item.signal.id
      });
    } else {
      selectMarket({
        exchange: notificationExchange(item.liquidation.exchange),
        symbol: item.liquidation.symbol,
        timeframe: "1m"
      });
    }
    closePanel();
  };

  return (
    <div className="pointer-events-auto relative z-[100]">
      <Button
        variant="ghost"
        size="sm"
        aria-label="Уведомления"
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative z-[100] cursor-pointer touch-manipulation select-none pointer-events-auto"
        onClick={activateBell}
        onTouchEnd={(event) => {
          if (event.cancelable) event.preventDefault();
          activateBell();
        }}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 z-[101] flex h-4 min-w-4 items-center justify-center rounded-full border border-terminal-950 bg-terminal-red px-1 text-[8px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </Button>

      {open ? createPortal(
        <>
          <button
            type="button"
            aria-label="Закрыть уведомления"
            className="fixed inset-0 z-[110] cursor-default bg-black/50 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none"
            onClick={closePanel}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Центр уведомлений"
            className="fixed inset-x-2 bottom-2 z-[200] flex max-h-[calc(100dvh-6rem)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-terminal-850/98 shadow-panel backdrop-blur-xl sm:bottom-auto sm:left-auto sm:right-4 sm:top-[5.25rem] sm:w-[26rem] sm:max-h-[min(38rem,calc(100vh-7rem))]"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-white">Уведомления</h2>
                <div className="mt-0.5 text-[9px] text-slate-600">
                  {notifications.length > 0 ? `Последние события · ${notifications.length}` : "Нет новых событий"}
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="cursor-pointer px-2 text-[10px] text-slate-500 hover:text-slate-200"
                onClick={clearNotifications}
                disabled={notifications.length === 0}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Очистить все
              </Button>
            </div>

            <div className="shrink-0 space-y-2 border-b border-white/[0.07] p-3">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    {soundEnabled ? (
                      <Volume2 className="h-4 w-4 text-terminal-green" />
                    ) : (
                      <VolumeX className="h-4 w-4 text-slate-500" />
                    )}
                    Звук сигналов
                  </div>
                  <div className="mt-0.5 text-[9px] text-slate-600">
                    {soundEnabled ? "Включен" : "Выключен"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="cursor-pointer px-2 text-[9px]"
                    onClick={handleTestSound}
                  >
                    Тест звука
                  </Button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={soundEnabled}
                    aria-label="Переключить звук"
                    onClick={handleSoundToggle}
                    onTouchEnd={(event) => {
                      if (event.cancelable) event.preventDefault();
                      handleSoundToggle();
                    }}
                    className={cn(
                      "relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition",
                      soundEnabled
                        ? "border-terminal-green/50 bg-terminal-green/25"
                        : "border-white/10 bg-white/[0.06]"
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-0.5 h-5 w-5 rounded-full transition",
                        soundEnabled ? "left-[1.375rem] bg-terminal-green" : "left-0.5 bg-slate-500"
                      )}
                    >
                      {soundEnabled ? <Check className="m-1 h-3 w-3 text-terminal-950" /> : null}
                    </span>
                  </button>
                </div>
              </div>
              <PushNotificationControl compact />
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-3">
              {notifications.length === 0 ? (
                <div className="flex min-h-40 flex-col items-center justify-center text-slate-600">
                  <BellOff className="h-7 w-7" />
                  <div className="mt-2 text-[10px]">Новых уведомлений нет</div>
                </div>
              ) : (
                notifications.map((item) => (
                  <NotificationRow key={item.id} item={item} onSelect={handleSelect} />
                ))
              )}
            </div>
          </section>
        </>,
        document.body
      ) : null}
    </div>
  );
}
