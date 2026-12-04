import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useTerminalStore } from "../stores/terminal-store";

export function ToastStack() {
  const toasts = useTerminalStore((state) => state.toasts);
  const dismiss = useTerminalStore((state) => state.dismissToast);
  return (
    <div className="fixed bottom-5 right-5 z-[70] flex w-[min(380px,calc(100vw-2.5rem))] flex-col gap-2">
      {toasts.map((toast) => {
        const Icon = toast.tone === "danger" ? AlertTriangle : toast.tone === "success" ? CheckCircle2 : Info;
        return (
          <div
            key={toast.id}
            className="flex items-start gap-3 rounded-xl border border-white/10 bg-terminal-850/95 p-3 shadow-panel backdrop-blur"
          >
            <Icon
              className={
                toast.tone === "danger"
                  ? "mt-0.5 h-4 w-4 text-terminal-red"
                  : toast.tone === "success"
                    ? "mt-0.5 h-4 w-4 text-terminal-green"
                    : "mt-0.5 h-4 w-4 text-terminal-cyan"
              }
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white">{toast.title}</div>
              <div className="mt-1 truncate text-[11px] text-slate-400">{toast.message}</div>
            </div>
            <button className="text-slate-600 hover:text-white" onClick={() => dismiss(toast.id)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
