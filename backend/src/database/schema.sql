CREATE TABLE IF NOT EXISTS signals (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  exchange TEXT NOT NULL,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  direction TEXT NOT NULL,
  type TEXT NOT NULL,
  confidence REAL NOT NULL,
  entry_price REAL NOT NULL,
  stop_loss REAL NOT NULL,
  tp1 REAL NOT NULL,
  tp2 REAL NOT NULL,
  tp3 REAL NOT NULL,
  atr REAL NOT NULL,
  volume_ratio REAL NOT NULL,
  price_change_percent REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  tp_hit INTEGER NOT NULL DEFAULT 0,
  metadata TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_signals_created_at ON signals(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_signals_symbol ON signals(symbol, timeframe);
CREATE INDEX IF NOT EXISTS idx_signals_status ON signals(status);

CREATE TABLE IF NOT EXISTS liquidations (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  exchange TEXT NOT NULL,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  price REAL NOT NULL,
  quantity REAL NOT NULL,
  notional_usdt REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_liquidations_created_at ON liquidations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_liquidations_symbol ON liquidations(symbol, created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
