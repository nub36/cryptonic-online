import type { TerminalDatabase } from "./database/database.js";
import type { TerminalSettings, Timeframe, TradingMode } from "./types.js";

const modeTimeframes: Record<TradingMode, Timeframe[]> = {
  scalp: ["1m", "5m"],
  swing: ["15m", "1h"]
};

export class SettingsService {
  private settings: TerminalSettings;
  private readonly key = "terminal_settings";

  constructor(
    defaults: TerminalSettings,
    private readonly database: TerminalDatabase
  ) {
    const stored = database.getSetting(this.key);
    this.settings = this.normalize(stored ? { ...defaults, ...JSON.parse(stored) } : defaults);
    database.setSetting(this.key, JSON.stringify(this.settings));
  }

  get(): TerminalSettings {
    return structuredClone(this.settings);
  }

  update(patch: Partial<TerminalSettings>): TerminalSettings {
    this.settings = this.normalize({ ...this.settings, ...patch });
    this.database.setSetting(this.key, JSON.stringify(this.settings));
    return this.get();
  }

  private normalize(settings: TerminalSettings): TerminalSettings {
    const mode: TradingMode = settings.mode === "swing" ? "swing" : "scalp";
    const allowed = modeTimeframes[mode];
    const compatible = settings.analysisTimeframes.filter((timeframe) => allowed.includes(timeframe));
    return {
      ...settings,
      mode,
      analysisTimeframes: compatible.length > 0 ? compatible : [...allowed],
      signalCooldownMinutes: Math.max(45, settings.signalCooldownMinutes),
      minLiquidationUsdt: 0
    };
  }
}
