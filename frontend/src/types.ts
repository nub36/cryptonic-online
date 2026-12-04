export type ExchangeName = "binance" | "kucoin" | "gateio" | "bingx";
export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
export type SignalDirection = "pump" | "dump" | "liquidation_rebound";
export type SignalStatus = "active" | "closed_tp" | "closed_sl";

export interface MarketSnapshot {
  exchange: ExchangeName;
  symbol: string;
  base: string;
  quote: string;
  lastPrice: number;
  priceChangePercent24h: number;
  quoteVolume24h: number;
  spreadBps: number;
  timestamp: number;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TradingSignal {
  id: string;
  createdAt: number;
  updatedAt: number;
  exchange: ExchangeName;
  symbol: string;
  timeframe: Timeframe;
  direction: SignalDirection;
  type: "volume_price" | "liquidation_cascade";
  confidence: number;
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  atr: number;
  volumeRatio: number;
  priceChangePercent: number;
  status: SignalStatus;
  tpHit: 0 | 1 | 2 | 3;
  metadata: Record<string, unknown>;
}

export interface LiquidationEvent {
  id: string;
  createdAt: number;
  exchange: string;
  symbol: string;
  side: "long" | "short";
  price: number;
  quantity: number;
  notionalUsdt: number;
}

export interface SignalStats {
  total: number;
  active: number;
  wins: number;
  losses: number;
  winRate: number;
  pnlPercent: number;
  averageRR: number;
}

export interface TerminalSettings {
  enabledExchanges: ExchangeName[];
  analysisTimeframes: Timeframe[];
  maxTrackedSymbols: number;
  min24hVolumeUsdt: number;
  volumeSpikePercent: number;
  priceImpulsePercent: number;
  impulseCandles: number;
  signalCooldownMinutes: number;
  minLiquidationUsdt: number;
  liquidationCascadeCount: number;
  liquidationCascadeWindowSeconds: number;
}

export interface TerminalFilters {
  exchange: ExchangeName | "all";
  min24hVolumeUsdt: number;
  minVolatilityPercent: number;
  timeframe: Timeframe;
  signalTimeframe: Timeframe | "all";
  minSignalVolumeRatio: number;
  search: string;
  signalDirection: SignalDirection | "all";
  signalStatus: SignalStatus | "all";
}

export interface ToastMessage {
  id: string;
  title: string;
  message: string;
  tone: "success" | "danger" | "info";
}
