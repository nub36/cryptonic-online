import { create } from "zustand";
import type {
  LiquidationEvent,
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
  liquidations: LiquidationEvent[];
  stats: SignalStats;
  settings: TerminalSettings;
  filters: TerminalFilters;
  selected: { exchange: MarketSnapshot["exchange"]; symbol: string; timeframe: Timeframe; signalId?: string };
  unread: number;
  soundEnabled: boolean;
  settingsOpen: boolean;
  toasts: ToastMessage[];
  setConnected: (connected: boolean) => void;
  setMarkets: (markets: MarketSnapshot[]) => void;
  setSignals: (signals: TradingSignal[]) => void;
  addSignal: (signal: TradingSignal) => void;
  updateSignal: (signal: TradingSignal) => void;
  setLiquidations: (liquidations: LiquidationEvent[]) => void;
  addLiquidation: (liquidation: LiquidationEvent) => void;
  setStats: (stats: SignalStats) => void;
  setSettings: (settings: TerminalSettings) => void;
  setFilters: (filters: Partial<TerminalFilters>) => void;
  selectMarket: (selection: TerminalState["selected"]) => void;
  clearUnread: () => void;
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
    averageMfePercent: 0
  },
  settings: defaultSettings,
  filters: defaultFilters,
  selected: { exchange: "binance", symbol: "BTC/USDT", timeframe: "5m" },
  unread: 0,
  soundEnabled: true,
  settingsOpen: false,
  toasts: [],
  setConnected: (connected) => set({ connected }),
  setMarkets: (markets) => set({ markets }),
  setSignals: (signals) => set({ signals }),
  addSignal: (signal) =>
    set((state) => ({
      signals: [signal, ...state.signals].slice(0, 250),
      unread: state.unread + 1
    })),
  updateSignal: (signal) =>
    set((state) => ({
      signals: state.signals.map((item) => (item.id === signal.id ? signal : item))
    })),
  setLiquidations: (liquidations) => set({ liquidations }),
  addLiquidation: (liquidation) =>
    set((state) => ({ liquidations: [liquidation, ...state.liquidations].slice(0, 250) })),
  setStats: (stats) => set({ stats }),
  setSettings: (settings) => set({ settings }),
  setFilters: (filters) => set((state) => ({ filters: { ...state.filters, ...filters } })),
  selectMarket: (selection) =>
    set((state) => ({
      selected: selection,
      filters: { ...state.filters, timeframe: selection.timeframe }
    })),
  clearUnread: () => set({ unread: 0 }),
  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  pushToast: (toast) => {
    const id = crypto.randomUUID();
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }].slice(-3) }));
    window.setTimeout(() => get().dismissToast(id), 5_500);
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }))
}));
