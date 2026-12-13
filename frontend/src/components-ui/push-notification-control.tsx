import { BellOff, BellRing, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushPermission,
  getPushSubscription,
  isPushSupported
} from "../lib/push";
import { useTerminalStore } from "../stores/terminal-store";
import { Button } from "./button";

export function PushNotificationControl({ compact = false }: { compact?: boolean }) {
  const pushToast = useTerminalStore((state) => state.pushToast);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState(getPushPermission);

  useEffect(() => {
    setPermission(getPushPermission());
    if (getPushPermission() === "denied") {
      setEnabled(false);
      return;
    }
    void getPushSubscription()
      .then((subscription) => setEnabled(Boolean(subscription)))
      .catch(() => setEnabled(false));
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (enabled) {
        await disablePushNotifications();
        setEnabled(false);
        pushToast({ title: "Push отключены", message: "Фоновые уведомления выключены", tone: "info" });
      } else {
        await enablePushNotifications();
        setEnabled(true);
        pushToast({
          title: "Push включены",
          message: "Ликвидации и сигналы будут приходить при закрытом сайте",
          tone: "success"
        });
      }
    } catch (error) {
      setPermission(getPushPermission());
      pushToast({
        title: "Не удалось изменить push",
        message: error instanceof Error ? error.message : "Неизвестная ошибка",
        tone: "danger"
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={
        compact
          ? "flex flex-col items-stretch gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
          : "flex items-center justify-between gap-3 rounded-xl border border-terminal-cyan/15 bg-terminal-cyan/[0.04] p-3"
      }
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-xs font-semibold text-white">
          {enabled ? <BellRing className="h-4 w-4 text-terminal-green" /> : <BellOff className="h-4 w-4 text-slate-500" />}
          {enabled ? "Push включены" : "🔔 Включить push-уведомления"}
        </div>
        <div className="mt-1 text-[9px] leading-relaxed text-slate-500">
          {permission === "denied"
            ? "Уведомления заблокированы. Откройте 🔒 → Настройки сайта → Уведомления → Разрешить."
            : isPushSupported()
            ? "Даже при закрытом сайте: ликвидации и торговые сигналы"
            : "Браузер не поддерживает системные push-уведомления"}
        </div>
      </div>
      <Button
        variant={enabled ? "danger" : "primary"}
        size="sm"
        className={compact ? "w-full sm:w-auto" : undefined}
        disabled={busy || !isPushSupported() || permission === "denied"}
        onClick={() => void toggle()}
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        {enabled ? "Выключить" : "Включить"}
      </Button>
    </div>
  );
}
