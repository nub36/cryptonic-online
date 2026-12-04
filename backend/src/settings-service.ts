import type { TerminalDatabase } from "./database/database.js";
import type { TerminalSettings } from "./types.js";

export class SettingsService {
  private settings: TerminalSettings;
  private readonly key = "terminal_settings";

  constructor(
    defaults: TerminalSettings,
    private readonly database: TerminalDatabase
  ) {
    const stored = database.getSetting(this.key);
    this.settings = stored ? { ...defaults, ...JSON.parse(stored) } : defaults;
    database.setSetting(this.key, JSON.stringify(this.settings));
  }

  get(): TerminalSettings {
    return structuredClone(this.settings);
  }

  update(patch: Partial<TerminalSettings>): TerminalSettings {
    this.settings = { ...this.settings, ...patch };
    this.database.setSetting(this.key, JSON.stringify(this.settings));
    return this.get();
  }
}
