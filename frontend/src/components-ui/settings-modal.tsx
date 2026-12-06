import { Activity, Save, Settings2, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { apiPatch } from "../lib/api";
import { useTerminalStore } from "../stores/terminal-store";
import type { ExchangeName, TerminalSettings, Timeframe, TradingMode } from "../types";
import { Button } from "./button";
import { Modal } from "./modal";
import { PushNotificationControl } from "./push-notification-control";
import { SegmentedControl } from "./segmented-control";
import { StrategyToggles } from "./strategy-toggles";

const exchangeOptions: Array<{ value: ExchangeName; label: string }> = [
  { value: "binance", label: "Binance" },
  { value: "kucoin", label: "KuCoin" },
  { value: "gateio", label: "Gate.io" },
  { value: "bingx", label: "BingX" }
];

const modeTimeframes: Record<TradingMode, Timeframe[]> = {
  scalp: ["1m", "5m"],
  swing: ["15m", "1h"]
};

const modeProfiles: Record<TradingMode, {
  label: string;
  description: string;
  rules: string[];
}> = {
  scalp: {
    label: "SCALP",
    description: "Быстрая реакция на импульс, удержание 5-30 минут",
    rules: ["RVOL >= 2.5x", "Body >= 60%", "SL = 1.2 ATR", "TP = 1.5R / 2.5R"]
  },
  swing: {
    label: "SWING / TREND",
    description: "Системное движение тренда, удержание часы и дни",
    rules: ["RVOL >= 3.5x", "Body >= 70%", "SL = 1.8 ATR", "TP = 2R / 4R"]
  }
};

export function SettingsModal() {
  const open = useTerminalStore((state) => state.settingsOpen);
  const settings = useTerminalStore((state) => state.settings);
  const setOpen = useTerminalStore((state) => state.setSettingsOpen);
  const setSettings = useTerminalStore((state) => state.setSettings);
  const pushToast = useTerminalStore((state) => state.pushToast);
  const [draft, setDraft] = useState<TerminalSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => setDraft(settings), [settings, open]);

  const toggleArrayValue = <T,>(values: T[], value: T): T[] =>
    values.includes(value) ? values.filter((item) => item !== value) : [...values, value];

  const changeMode = (mode: TradingMode) => {
    const allowed = modeTimeframes[mode];
    const compatible = draft.analysisTimeframes.filter((timeframe) => allowed.includes(timeframe));
    setDraft({
      ...draft,
      mode,
      analysisTimeframes: compatible.length > 0 ? compatible : allowed
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const updated = await apiPatch<TerminalSettings>("/api/settings", draft);
      setSettings(updated);
      setOpen(false);
      pushToast({ title: "Настройки сохранены", message: "Детектор сигналов обновлён", tone: "success" });
    } catch (error) {
      pushToast({
        title: "Ошибка сохранения",
        message: error instanceof Error ? error.message : "Unknown error",
        tone: "danger"
      });
    } finally {
      setSaving(false);
    }
  };

  const numberField = (
    label: string,
    key: keyof TerminalSettings,
    suffix: string,
    step = 1
  ) => (
    <label className="block">
      <span className="text-[9px] font-medium uppercase tracking-[0.12em] text-slate-500">{label}</span>
      <div className="relative mt-1">
        <input
          type="number"
          step={step}
          value={draft[key] as number}
          onChange={(event) => setDraft({ ...draft, [key]: Number(event.target.value) })}
          className="h-10 w-full rounded-lg border border-white/10 bg-terminal-950 px-3 pr-12 font-mono text-xs text-slate-200 outline-none focus:border-terminal-cyan/50"
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[9px] text-slate-600">{suffix}</span>
      </div>
    </label>
  );

  return (
    <Modal open={open} title="Настройки торгового движка" onClose={() => setOpen(false)}>
      <div className="space-y-6">
        <section>
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-white">
            <TrendingUp className="h-4 w-4 text-terminal-cyan" /> Режим торгового движка
          </div>
          <SegmentedControl<TradingMode>
            value={draft.mode}
            options={[
              { value: "scalp", label: "SCALP · 1m / 5m" },
              { value: "swing", label: "SWING · 15m / 1h" }
            ]}
            onChange={changeMode}
          />
          <div className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-white">{modeProfiles[draft.mode].label}</div>
                <div className="mt-1 text-[10px] text-slate-500">{modeProfiles[draft.mode].description}</div>
              </div>
              <Activity className="h-5 w-5 shrink-0 text-terminal-cyan" />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {modeProfiles[draft.mode].rules.map((rule) => (
                <div key={rule} className="rounded-lg bg-terminal-950/55 px-2.5 py-2 font-mono text-[9px] text-slate-400">
                  {rule}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section>
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-white">
            <Settings2 className="h-4 w-4 text-terminal-cyan" /> Источники данных
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {exchangeOptions.map((exchange) => {
              const active = draft.enabledExchanges.includes(exchange.value);
              return (
                <button
                  key={exchange.value}
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      enabledExchanges: toggleArrayValue(draft.enabledExchanges, exchange.value)
                    })
                  }
                  className={`rounded-lg border p-3 text-xs transition ${
                    active
                      ? "border-terminal-cyan/35 bg-terminal-cyan/[0.07] text-white"
                      : "border-white/[0.07] bg-white/[0.02] text-slate-500"
                  }`}
                >
                  <span
                    className={`mr-2 inline-block h-2 w-2 rounded-full ${
                      active ? "bg-terminal-green shadow-[0_0_8px_rgba(36,199,139,.7)]" : "bg-slate-700"
                    }`}
                  />
                  {exchange.label}
                </button>
              );
            })}
          </div>
        </section>

        <StrategyToggles />

        <section>
          <div className="mb-3 text-xs font-semibold text-white">Таймфреймы анализа</div>
          <div className="flex flex-wrap gap-2">
            {modeTimeframes[draft.mode].map((timeframe) => {
              const active = draft.analysisTimeframes.includes(timeframe);
              return (
                <button
                  key={timeframe}
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      analysisTimeframes: toggleArrayValue(draft.analysisTimeframes, timeframe)
                    })
                  }
                  className={`h-9 rounded-lg border px-4 font-mono text-xs transition ${
                    active
                      ? "border-terminal-cyan/40 bg-terminal-cyan/10 text-terminal-cyan"
                      : "border-white/[0.07] text-slate-500 hover:text-white"
                  }`}
                >
                  {timeframe}
                </button>
              );
            })}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3">
          {numberField("Price impulse", "priceImpulsePercent", "%", 0.1)}
          {numberField("Impulse lookback", "impulseCandles", "candles")}
          {numberField("Signal cooldown", "signalCooldownMinutes", "min")}
          {numberField("Min 24H volume", "min24hVolumeUsdt", "USDT", 1_000_000)}
          {numberField("Min liquidation", "minLiquidationUsdt", "USDT", 10_000)}
          {numberField("Tracked symbols", "maxTrackedSymbols", "top")}
          {numberField("Cascade threshold", "liquidationCascadeCount", "events")}
          {numberField("Cascade window", "liquidationCascadeWindowSeconds", "sec")}
        </section>

        <section>
          <div className="mb-3 text-xs font-semibold text-white">Системные уведомления</div>
          <PushNotificationControl />
        </section>

        <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          <div>
            <div className="text-xs font-medium text-slate-200">Take Profit / Stop Loss</div>
            <div className="mt-1 text-[9px] text-slate-600">
              Активный профиль автоматически применяет ATR-стоп и Risk/Reward из своей стратегии. Cooldown защищает пару от повторных сигналов в течение 45 минут.
            </div>
          </div>
          <Button variant="primary" onClick={() => void save()} disabled={saving}>
            <Save className="h-4 w-4" />
            {saving ? "Сохранение…" : "Сохранить"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
