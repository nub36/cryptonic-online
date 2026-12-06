import { create } from "zustand";
import { loadActiveStrategies, persistActiveStrategies } from "../lib/strategy";
import type {
  ActiveStrategies,
  LiquidationEvent,
  MarketEvent,
  MarketSnapshot,
  SignalDirection,
  SignalStats,
  SignalStatus,
  TerminalFilters,
  TerminalSettings,
  Timeframe,
  ToastMessage,
  TradingSignal
} from "../types";

interface TerminalState {
  connected: boolean;
  markets: MarketSnapshot[];
  signals: TradingSignal[];
  marketEvents: MarketEvent[];
  liquidations: LiquidationEvent[];
  stats: SignalStats;
  settings: TerminalSettings;
  activeStrategies: ActiveStrategies;
  filters: TerminalFilters;
  selected: { exchange: MarketSnapshot["exchange"]; symbol: string; timeframe: Timeframe; signalId?: string };
  unread: number;
  notificationsClearedAt: number;
  soundEnabled: boolean;
  settingsOpen: boolean;
  toasts: ToastMessage[];
  setConnected: (connected: boolean) => void;
  setMarkets: (markets: MarketSnapshot[]) => void;
  setSignals: (signals: TradingSignal[]) => void;
  addSignal: (signal: TradingSignal) => boolean;
  setMarketEvents: (marketEvents: MarketEvent[]) => void;
  addMarketEvent: (marketEvent: MarketEvent) => void;
  updateSignal: (signal: TradingSignal) => void;
  setLiquidations: (liquidations: LiquidationEvent[]) => void;
  addLiquidation: (liquidation: LiquidationEvent) => boolean;
  setStats: (stats: SignalStats) => void;
  setSettings: (settings: TerminalSettings) => void;
  setStrategyEnabled: (strategy: keyof ActiveStrategies, enabled: boolean) => void;
  setFilters: (filters: Partial<TerminalFilters>) => void;
  selectMarket: (selection: TerminalState["selected"]) => void;
  clearUnread: () => void;
  clearNotifications: () => void;
  toggleSound: () => void;
  setSettingsOpen: (open: boolean) => void;
  pushToast: (toast: Omit<ToastMessage, "id">) => void;
  dismissToast: (id: string) => void;
}

const defaultFilters: TerminalFilters = {
  exchange: "all",
  min24hVolumeUsdt: 10_000_000,
  minVolatilityPercent: 0,
  timeframe: "5m",
  signalTimeframe: "all",
  minSignalVolumeRatio: 0,
  search: "",
  signalType: "all",
  signalMode: "all",
  signalStrategy: "all",
  signalDirection: "all",
  signalStatus: "all"
};

const defaultActiveStrategies: ActiveStrategies = {
  smc_sniper: true,
  bollinger_breakout: true,
  liquidation_reversal: true,
  min_max_liquidity_ob: true
};

const defaultSettings: TerminalSettings = {
  mode: "scalp",
  enabledExchanges: ["binance", "kucoin", "gateio", "bingx"],
  analysisTimeframes: ["5m"],
  maxTrackedSymbols: 100,
  min24hVolumeUsdt: 10_000_000,
  volumeSpikePercent: 180,
  priceImpulsePercent: 1.8,
  impulseCandles: 3,
  signalCooldownMinutes: 45,
  minLiquidationUsdt: 50_000,
  liquidationCascadeCount: 5,
  liquidationCascadeWindowSeconds: 60
};

export const useTerminalStore = create<TerminalState>((set, get) => ({
  connected: false,
  markets: [],
  signals: [],
  marketEvents: [],
  liquidations: [],
  stats: {
    total: 0,
    active: 0,
    wins: 0,
    losses: 0,
    winRate: 0,
    pnlPercent: 0,
    averageRR: 0,
    averageMaePercent: 0,
    averageMfePercent: 0,
    profitFactor: 0
  },
  settings: defaultSettings,
  activeStrategies: loadActiveStrategies(),
  filters: defaultFilters,
  selected: { exchange: "binance", symbol: "BTC/USDT", timeframe: "5m" },
  unread: 0,
  notificationsClearedAt: 0,
  soundEnabled: true,
  settingsOpen: false,
  toasts: [],
  setConnected: (connected) => set({ connected }),
  setMarkets: (markets) => set({ markets }),
  setSignals: (signals) => set({ signals }),
  addSignal: (signal) => {
    let added = false;
    set((state) => {
      if (state.signals.some((item) => item.id === signal.id)) return state;
      added = true;
      return {
        signals: [signal, ...state.signals].slice(0, 250),
        unread:
          state.activeStrategies[signal.strategy] &&
          signal.createdAt > state.notificationsClearedAt
            ? state.unread + 1
            : state.unread
      };
    });
    return added;
  },
  setMarketEvents: (marketEvents) => set({ marketEvents }),
  addMarketEvent: (marketEvent) =>
    set((state) => ({
      marketEvents: [marketEvent, ...state.marketEvents].slice(0, 250)
    })),
  updateSignal: (signal) =>
    set((state) => ({
      signals: state.signals.map((item) => (item.id === signal.id ? signal : item))
    })),
  setLiquidations: (liquidations) => set({ liquidations }),
  addLiquidation: (liquidation) => {
    let added = false;
    set((state) => {
      if (state.liquidations.some((item) => item.id === liquidation.id)) return state;
      added = true;
      const usdValue = liquidation.usdValue ?? liquidation.notionalUsdt ?? 0;
      return {
        liquidations: [liquidation, ...state.liquidations].slice(0, 500),
        unread: usdValue >= 50_000 && liquidation.createdAt > state.notificationsClearedAt
          ? state.unread + 1
          : state.unread
      };
    });
    return added;
  },
  setStats: (stats) => set({ stats }),
  setSettings: (settings) => set({ settings }),
  setStrategyEnabled: (strategy, enabled) =>
    set((state) => {
      const activeStrategies = { ...state.activeStrategies, [strategy]: enabled };
      persistActiveStrategies(activeStrategies);
      return { activeStrategies };
    }),
  setFilters: (filters) => set((state) => ({ filters: { ...state.filters, ...filters } })),
  selectMarket: (selection) =>
    set((state) => ({
      selected: selection,
      filters: { ...state.filters, timeframe: selection.timeframe }
    })),
  clearUnread: () => set({ unread: 0 }),
  clearNotifications: () => set({ unread: 0, notificationsClearedAt: Date.now() }),
  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  pushToast: (toast) => {
    const id = crypto.randomUUID();
    set((state) => {
      const duplicate = state.toasts.some(
        (item) => item.title === toast.title && item.message === toast.message
      );
      return duplicate ? state : { toasts: [...state.toasts, { ...toast, id }].slice(-3) };
    });
    window.setTimeout(() => get().dismissToast(id), 5_500);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
}));
