export type ExchangeName = "binance" | "kucoin" | "gateio" | "bingx";
export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
export type TradingMode = "scalp" | "swing";
export type SignalDirection = "pump" | "dump" | "liquidation_rebound";
export type SignalType = "pump" | "dump";
export type DetectorType = "volume_price" | "liquidation_cascade";
export type SignalStrategy =
  | "smc_sniper"
  | "bollinger_breakout"
  | "liquidation_reversal"
  | "min_max_liquidity_ob";
export type SignalStatus =
  | "active"
  | "breakeven_protected"
  | "tp1_hit"
  | "tp2_hit"
  | "sl_hit"
  | "expired"
  | "closed_tp"
  | "closed_sl";
export type BtcTrend = "bullish" | "bearish" | "neutral";
export type SignalPriority = "normal" | "high" | "critical";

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
  quoteVolume?: number;
  takerBuyQuoteVolume?: number;
}

export interface TradingSignal {
  id: string;
  createdAt: number;
  updatedAt: number;
  exchange: ExchangeName;
  symbol: string;
  timeframe: Timeframe;
  mode: TradingMode;
  direction: SignalDirection;
  type: SignalType;
  detectorType: DetectorType;
  strategy: SignalStrategy;
  priority: SignalPriority;
  confidence: number;
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  atr: number;
  rvol: number;
  volumeRatio: number;
  candleBodyRatio: number;
  btcTrend: BtcTrend;
  liquidationVolume60s: number;
  maePercent: number;
  mfePercent: number;
  durationMinutes: number;
  expiresAt: number;
  priceChangePercent: number;
  status: SignalStatus;
  tpHit: 0 | 1 | 2 | 3;
  metadata: Record<string, unknown>;
}

export interface LiquidationEvent {
  id: string;
  createdAt: number;
  timestamp: number;
  exchange: string;
  symbol: string;
  side: "long" | "short";
  price: number;
  quantity: number;
  qty: number;
  notionalUsdt: number;
  usdValue: number;
}

export interface WebPushSubscription {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export type MarketEventType =
  | "PUMP"
  | "DUMP"
  | "BOUNCE"
  | "PULLBACK"
  | "SQUEEZE_PUMP"
  | "CASCADE_DUMP";

export interface MarketEvent {
  id: string;
  createdAt: number;
  exchange: ExchangeName;
  symbol: string;
  eventType: MarketEventType;
  price: number;
  returnPercent: number;
  preReturn1hPercent: number;
  thresholdPercent: number;
  rvol: number;
  quoteVolumeWindowUsdt: number;
  buyRatio: number;
  dominance: number;
  score: number;
  hasLiquidation: boolean;
  btcRelativeStrength: boolean;
  note: string;
}

export interface SignalStats {
  total: number;
  active: number;
  wins: number;
  losses: number;
  winRate: number;
  pnlPercent: number;
  averageRR: number;
  averageMaePercent: number;
  averageMfePercent: number;
  profitFactor: number;
}

export interface TerminalSettings {
  mode: TradingMode;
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

export interface SignalContext {
  btcTrend: BtcTrend;
  btcChangePercent: number;
  liquidationVolume60s: {
    long: number;
    short: number;
  };
  liquidationVolume180s?: {
    long: number;
    short: number;
  };
  consecutiveStops?: number;
  htf?: HtfTrendContext;
}

export interface HtfTrendContext {
  price: number;
  ema200: number;
  trend: "bullish" | "bearish" | "neutral";
  timeframe?: "1h" | "15m";
  fallback?: boolean;
}

export interface SignalExportFilters {
  from?: number;
  to?: number;
  type?: SignalType;
  mode?: TradingMode;
  strategy?: SignalStrategy;
}

export interface MarketFilters {
  exchange?: ExchangeName;
  min24hVolumeUsdt?: number;
  minVolatilityPercent?: number;
  search?: string;
  limit?: number;
}
