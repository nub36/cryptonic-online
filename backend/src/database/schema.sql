CREATE TABLE IF NOT EXISTS signals (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  exchange TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'scalp',
  direction TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('pump', 'dump')),
  detector_type TEXT NOT NULL DEFAULT 'volume_price' CHECK (detector_type IN ('volume_price', 'liquidation_cascade')),
  strategy TEXT NOT NULL DEFAULT 'bollinger_breakout' CHECK (strategy IN ('smc_sniper', 'bollinger_breakout', 'liquidation_reversal')),
  priority TEXT NOT NULL DEFAULT 'normal',
  confidence REAL NOT NULL,
  entry_price REAL NOT NULL,
  stop_loss REAL NOT NULL,
  tp1 REAL NOT NULL,
  tp2 REAL NOT NULL,
  tp3 REAL NOT NULL,
  atr REAL NOT NULL,
  rvol REAL NOT NULL DEFAULT 0,
  volume_ratio REAL NOT NULL,
  candle_body_ratio REAL NOT NULL DEFAULT 0,
  btc_trend TEXT NOT NULL DEFAULT 'neutral',
  liquidation_volume_60s REAL NOT NULL DEFAULT 0,
  mae_percent REAL NOT NULL DEFAULT 0,
  mfe_percent REAL NOT NULL DEFAULT 0,
  duration_minutes REAL NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0,
  price_change_percent REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  tp_hit INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_signals_created_at ON signals(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_signals_symbol ON signals(symbol, timeframe);
CREATE INDEX IF NOT EXISTS idx_signals_status ON signals(status);
CREATE INDEX IF NOT EXISTS idx_signals_mode ON signals(mode, type);
CREATE INDEX IF NOT EXISTS idx_signals_strategy ON signals(strategy, created_at DESC);

CREATE TABLE IF NOT EXISTS liquidations (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  exchange TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('LONG', 'SHORT')),
  price REAL NOT NULL,
  qty REAL NOT NULL,
  usd_value REAL NOT NULL,
  timestamp INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  expiration_time INTEGER,
  subscription_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_active ON push_subscriptions(active, updated_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
