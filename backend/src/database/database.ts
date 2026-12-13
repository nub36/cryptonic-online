import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  LiquidationEvent,
  SignalExportFilters,
  SignalStats,
  SignalStatus,
  TradingSignal,
  WebPushSubscription
} from "../types.js";
import { round } from "../utils.js";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));

type SignalRow = {
  id: string;
  created_at: number;
  updated_at: number;
  exchange: TradingSignal["exchange"];
  symbol: string;
  timeframe: TradingSignal["timeframe"];
  mode: TradingSignal["mode"];
  direction: TradingSignal["direction"];
  type: TradingSignal["type"];
  detector_type: TradingSignal["detectorType"];
  strategy: TradingSignal["strategy"];
  priority: TradingSignal["priority"];
  confidence: number;
  entry_price: number;
  stop_loss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  atr: number;
  rvol: number;
  volume_ratio: number;
  candle_body_ratio: number;
  btc_trend: TradingSignal["btcTrend"];
  liquidation_volume_60s: number;
  mae_percent: number;
  mfe_percent: number;
  duration_minutes: number;
  expires_at: number;
  price_change_percent: number;
  status: SignalStatus;
  tp_hit: 0 | 1 | 2 | 3;
  metadata: string;
};

type SignalQueryOptions = {
  limit?: number;
  offset?: number;
  exchange?: string;
  symbol?: string;
  direction?: string;
  status?: SignalStatus;
  timeframe?: string;
  mode?: TradingSignal["mode"];
  type?: TradingSignal["type"];
  strategy?: TradingSignal["strategy"];
  from?: number;
  to?: number;
};

type LifecyclePatch = {
  status?: SignalStatus;
  tpHit?: 0 | 1 | 2 | 3;
  stopLoss?: number;
  maePercent?: number;
  mfePercent?: number;
  durationMinutes?: number;
};

type LiquidationRow = {
  id: string;
  symbol: string;
  exchange: string;
  side: string;
  price: number;
  qty?: number;
  usd_value?: number;
  timestamp?: number;
  quantity?: number;
  notional_usdt?: number;
  created_at?: number;
};

type LiquidationQueryOptions = {
  limit?: number;
  symbol?: string;
  exchange?: string;
  minUsd?: number;
};

type PushSubscriptionRow = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  expiration_time: number | null;
  subscription_json: string;
  created_at: number;
  updated_at: number;
  active: number;
};

const migrationColumns: Record<string, string> = {
  mode: "TEXT NOT NULL DEFAULT 'scalp'",
  detector_type: "TEXT NOT NULL DEFAULT 'volume_price'",
  strategy: "TEXT NOT NULL DEFAULT 'bollinger_breakout'",
  priority: "TEXT NOT NULL DEFAULT 'normal'",
  rvol: "REAL NOT NULL DEFAULT 0",
  candle_body_ratio: "REAL NOT NULL DEFAULT 0",
  btc_trend: "TEXT NOT NULL DEFAULT 'neutral'",
  liquidation_volume_60s: "REAL NOT NULL DEFAULT 0",
  mae_percent: "REAL NOT NULL DEFAULT 0",
  mfe_percent: "REAL NOT NULL DEFAULT 0",
  duration_minutes: "REAL NOT NULL DEFAULT 0",
  expires_at: "INTEGER NOT NULL DEFAULT 0"
};

export class TerminalDatabase {
  private readonly database: Database.Database;
  private liquidationSideCase: "lower" | "upper" = "lower";

  constructor(databasePath: string) {
    if (databasePath !== ":memory:") {
      mkdirSync(path.dirname(databasePath), { recursive: true });
    }
    this.database = new Database(databasePath);
    this.database.pragma("journal_mode = WAL");
    this.database.pragma("foreign_keys = ON");
    const schemaPath = path.join(moduleDirectory, "schema.sql");
    this.database.exec(readFileSync(schemaPath, "utf8"));
    this.migrate();
  }

  insertSignal(signal: TradingSignal): void {
    this.database
      .prepare(
        `INSERT INTO signals (
          id, created_at, updated_at, exchange, symbol, timeframe, mode, direction, type,
          detector_type, strategy, priority, confidence, entry_price, stop_loss, tp1, tp2, tp3, atr,
          rvol, volume_ratio, candle_body_ratio, btc_trend, liquidation_volume_60s,
          mae_percent, mfe_percent, duration_minutes, expires_at, price_change_percent,
          status, tp_hit, metadata
        ) VALUES (
          @id, @createdAt, @updatedAt, @exchange, @symbol, @timeframe, @mode, @direction, @type,
          @detectorType, @strategy, @priority, @confidence, @entryPrice, @stopLoss, @tp1, @tp2, @tp3, @atr,
          @rvol, @volumeRatio, @candleBodyRatio, @btcTrend, @liquidationVolume60s,
          @maePercent, @mfePercent, @durationMinutes, @expiresAt, @priceChangePercent,
          @status, @tpHit, @metadata
        )`
      )
      .run({ ...signal, metadata: JSON.stringify(signal.metadata) });
  }

  updateSignalStatus(id: string, status: SignalStatus, tpHit: 0 | 1 | 2 | 3 = 0): void {
    this.updateSignalLifecycle(id, { status, tpHit });
  }

  updateSignalLifecycle(id: string, patch: LifecyclePatch): void {
    const current = this.getSignal(id);
    if (!current) return;
    const next = {
      status: patch.status ?? current.status,
      tpHit: patch.tpHit ?? current.tpHit,
      stopLoss: patch.stopLoss ?? current.stopLoss,
      maePercent: patch.maePercent ?? current.maePercent,
      mfePercent: patch.mfePercent ?? current.mfePercent,
      durationMinutes: patch.durationMinutes ?? current.durationMinutes,
      updatedAt: Date.now()
    };
    this.database
      .prepare(
        `UPDATE signals
         SET status = @status, tp_hit = @tpHit, stop_loss = @stopLoss, mae_percent = @maePercent,
             mfe_percent = @mfePercent, duration_minutes = @durationMinutes,
             updated_at = @updatedAt
         WHERE id = @id`
      )
      .run({ id, ...next });
  }

  listSignals(options: SignalQueryOptions = {}): TradingSignal[] {
    const conditions: string[] = [];
    const params: Record<string, unknown> = {};
    for (const [key, column] of [
      ["exchange", "exchange"],
      ["symbol", "symbol"],
      ["direction", "direction"],
      ["status", "status"],
      ["timeframe", "timeframe"],
      ["mode", "mode"],
      ["type", "type"],
      ["strategy", "strategy"]
    ] as const) {
      const value = options[key];
      if (value) {
        conditions.push(`${column} = @${key}`);
        params[key] = value;
      }
    }
    if (options.from !== undefined) {
      conditions.push("created_at >= @from");
      params.from = options.from;
    }
    if (options.to !== undefined) {
      conditions.push("created_at <= @to");
      params.to = options.to;
    }
    params.limit = Math.min(options.limit ?? 100, 100_000);
    params.offset = Math.max(options.offset ?? 0, 0);
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const rows = this.database
      .prepare(`SELECT * FROM signals ${where} ORDER BY created_at DESC LIMIT @limit OFFSET @offset`)
      .all(params) as SignalRow[];
    return rows.map((row) => this.mapSignal(row));
  }

  getSignal(id: string): TradingSignal | undefined {
    const row = this.database
      .prepare<[string], SignalRow>("SELECT * FROM signals WHERE id = ?")
      .get(id);
    return row ? this.mapSignal(row) : undefined;
  }

  getActiveSignals(): TradingSignal[] {
    const rows = this.database
      .prepare<[], SignalRow>(
        `SELECT * FROM signals
         WHERE status IN ('active', 'breakeven_protected', 'tp1_hit')
         ORDER BY created_at DESC`
      )
      .all();
    return rows.map((row) => this.mapSignal(row));
  }

  getSignalStats(options: SignalExportFilters = {}): SignalStats {
    const conditions: string[] = [];
    const params: Record<string, unknown> = {};
    if (options.from !== undefined) {
      conditions.push("created_at >= @from");
      params.from = options.from;
    }
    if (options.to !== undefined) {
      conditions.push("created_at <= @to");
      params.to = options.to;
    }
    if (options.type) {
      conditions.push("type = @type");
      params.type = options.type;
    }
    if (options.mode) {
      conditions.push("mode = @mode");
      params.mode = options.mode;
    }
    if (options.strategy) {
      conditions.push("strategy = @strategy");
      params.strategy = options.strategy;
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const row = this.database
      .prepare(
        `WITH scored AS (
          SELECT
            *,
            CASE
              WHEN status IN ('tp1_hit', 'tp2_hit', 'closed_tp') AND direction IN ('pump', 'liquidation_rebound') THEN (tp1 - entry_price) / entry_price * 100
              WHEN status IN ('tp1_hit', 'tp2_hit', 'closed_tp') AND direction = 'dump' THEN (entry_price - tp1) / entry_price * 100
              WHEN status IN ('sl_hit', 'closed_sl') AND direction IN ('pump', 'liquidation_rebound') THEN (stop_loss - entry_price) / entry_price * 100
              WHEN status IN ('sl_hit', 'closed_sl') AND direction = 'dump' THEN (entry_price - stop_loss) / entry_price * 100
              ELSE 0
            END AS trade_pnl
          FROM signals
          ${where}
        )
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status IN ('active', 'breakeven_protected', 'tp1_hit') THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN status IN ('tp1_hit', 'tp2_hit', 'closed_tp') THEN 1 ELSE 0 END) AS wins,
          SUM(CASE WHEN status IN ('sl_hit', 'closed_sl') THEN 1 ELSE 0 END) AS losses,
          COALESCE(AVG(CASE WHEN status IN ('tp1_hit', 'tp2_hit', 'closed_tp') THEN mae_percent END), 0) AS average_mae,
          COALESCE(AVG(mfe_percent), 0) AS average_mfe,
          COALESCE(SUM(trade_pnl), 0) AS pnl_percent,
          COALESCE(AVG(CASE
            WHEN direction IN ('pump', 'liquidation_rebound') THEN (tp2 - entry_price) / ABS(entry_price - stop_loss)
            WHEN direction = 'dump' THEN (entry_price - tp2) / ABS(entry_price - stop_loss)
            ELSE 0 END), 0) AS average_rr,
          COALESCE(SUM(CASE WHEN trade_pnl > 0 THEN trade_pnl ELSE 0 END), 0) AS gross_profit,
          COALESCE(SUM(CASE WHEN trade_pnl < 0 THEN -trade_pnl ELSE 0 END), 0) AS gross_loss
        FROM scored`
      )
      .get(params) as {
        total: number;
        active: number;
        wins: number;
        losses: number;
        average_mae: number;
        average_mfe: number;
        pnl_percent: number;
        average_rr: number;
        gross_profit: number;
        gross_loss: number;
      };
    const decided = (row?.wins ?? 0) + (row?.losses ?? 0);
    return {
      total: row?.total ?? 0,
      active: row?.active ?? 0,
      wins: row?.wins ?? 0,
      losses: row?.losses ?? 0,
      winRate: decided > 0 ? round(((row?.wins ?? 0) / decided) * 100, 2) : 0,
      pnlPercent: round(row?.pnl_percent ?? 0, 2),
      averageRR: round(row?.average_rr ?? 0, 2),
      averageMaePercent: round(row?.average_mae ?? 0, 2),
      averageMfePercent: round(row?.average_mfe ?? 0, 2),
      profitFactor: (row?.gross_loss ?? 0) > 0
        ? round((row?.gross_profit ?? 0) / row!.gross_loss, 2)
        : (row?.gross_profit ?? 0) > 0 ? 999 : 0
    };
  }

  exportSignalsCsv(options: SignalExportFilters = {}): string {
    const signals = this.listSignals({ ...options, limit: 100_000, offset: 0 });
    const headers = [
      "id",
      "created_at",
      "created_at_iso",
      "updated_at",
      "mode",
      "type",
      "detector_type",
      "strategy",
      "symbol",
      "exchange",
      "timeframe",
      "direction",
      "entry_price",
      "sl_price",
      "tp1_price",
      "tp2_price",
      "tp3_price",
      "atr",
      "rvol",
      "candle_body_ratio",
      "btc_trend",
      "liquidation_volume_60s",
      "mae_percent",
      "mfe_percent",
      "duration_minutes",
      "expires_at",
      "expires_at_iso",
      "status",
      "tp_hit",
      "priority",
      "confidence",
      "price_change_percent",
      "metadata"
    ];
    const escape = (value: unknown) => {
      const raw = String(value ?? "");
      const safe =
        typeof value === "string" && /^[\t\r=+\-@]/.test(value)
          ? `'${value}`
          : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = signals.map((signal) => [
      signal.id,
      signal.createdAt,
      new Date(signal.createdAt).toISOString(),
      signal.updatedAt,
      signal.mode,
      signal.type,
      signal.detectorType,
      signal.strategy,
      signal.symbol,
      signal.exchange,
      signal.timeframe,
      signal.direction,
      signal.entryPrice,
      signal.stopLoss,
      signal.tp1,
      signal.tp2,
      signal.tp3,
      signal.atr,
      signal.rvol,
      signal.candleBodyRatio,
      signal.btcTrend,
      signal.liquidationVolume60s,
      signal.maePercent,
      signal.mfePercent,
      signal.durationMinutes,
      signal.expiresAt,
      signal.expiresAt > 0 ? new Date(signal.expiresAt).toISOString() : "",
      signal.status,
      signal.tpHit,
      signal.priority,
      signal.confidence,
      signal.priceChangePercent,
      JSON.stringify(signal.metadata)
    ].map(escape).join(","));
    return [headers.join(","), ...rows].join("\n");
  }

  insertLiquidation(event: LiquidationEvent): void {
    const timestampValue = Number(event.timestamp ?? event.createdAt);
    const timestamp = Number.isFinite(timestampValue) ? Math.max(0, Math.floor(timestampValue)) : Date.now();
    const qtyValue = Number(event.qty ?? event.quantity);
    const qty = Number.isFinite(qtyValue) ? Math.max(0, round(qtyValue, 8)) : 0;
    const usdValueInput = Number(event.usdValue ?? event.notionalUsdt);
    const usdValue = Number.isFinite(usdValueInput) ? Math.max(0, round(usdValueInput, 2)) : 0;
    const priceValue = Number(event.price);
    const price = Number.isFinite(priceValue) ? Math.max(0, round(priceValue, 8)) : 0;
    const normalizedSide = String(event.side ?? "").toLowerCase() === "short" ? "short" : "long";
    const side = this.liquidationSideCase === "upper" ? normalizedSide.toUpperCase() : normalizedSide;
    const existingColumns = new Set(
      (this.database.prepare("PRAGMA table_info(liquidations)").all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    );
    const columns = ["id", "symbol", "exchange", "side", "price", "qty", "usd_value", "timestamp"];
    const values = ["@id", "@symbol", "@exchange", "@side", "@price", "@qty", "@usdValue", "@timestamp"];
    const params: Record<string, unknown> = {
      id: event.id,
      symbol: event.symbol,
      exchange: event.exchange,
      side,
      price,
      qty,
      usdValue,
      timestamp
    };
    const legacyValues: Record<string, [string, unknown]> = {
      amount: ["@amount", qty],
      quantity: ["@quantity", qty],
      notional_usdt: ["@notionalUsdt", usdValue],
      created_at: ["@createdAt", timestamp]
    };
    for (const [column, [placeholder, value]] of Object.entries(legacyValues)) {
      if (existingColumns.has(column)) {
        columns.push(column);
        values.push(placeholder);
        params[placeholder.slice(1)] = value;
      }
    }
    this.database
      .prepare(
        `INSERT OR IGNORE INTO liquidations
          (${columns.join(", ")})
         VALUES (${values.join(", ")})`
      )
      .run(params);
    this.database
      .prepare(
        `DELETE FROM liquidations
         WHERE id NOT IN (
           SELECT id FROM liquidations
           ORDER BY timestamp DESC, id DESC
           LIMIT 500
         )`
      )
      .run();
  }

  listLiquidations(options: LiquidationQueryOptions = {}): LiquidationEvent[] {
    const conditions: string[] = [];
    const params: Record<string, unknown> = { limit: Math.min(options.limit ?? 100, 500) };
    if (options.symbol) {
      conditions.push("symbol = @symbol");
      params.symbol = options.symbol;
    }
    if (options.exchange) {
      conditions.push("exchange = @exchange");
      params.exchange = options.exchange;
    }
    if (options.minUsd !== undefined) {
      conditions.push("usd_value >= @minUsd");
      params.minUsd = options.minUsd;
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const rows = this.database
      .prepare(`SELECT * FROM liquidations ${where} ORDER BY timestamp DESC, id DESC LIMIT @limit`)
      .all(params) as LiquidationRow[];
    return rows.map((row) => this.mapLiquidation(row));
  }

  upsertPushSubscription(subscription: WebPushSubscription): void {
    const now = Date.now();
    this.database
      .prepare(
        `INSERT INTO push_subscriptions
          (id, endpoint, p256dh, auth, expiration_time, subscription_json, created_at, updated_at, active)
         VALUES (@id, @endpoint, @p256dh, @auth, @expirationTime, @subscriptionJson, @now, @now, 1)
         ON CONFLICT(endpoint) DO UPDATE SET
           p256dh = excluded.p256dh,
           auth = excluded.auth,
           expiration_time = excluded.expiration_time,
           subscription_json = excluded.subscription_json,
           updated_at = excluded.updated_at,
           active = 1`
      )
      .run({
        id: crypto.randomUUID(),
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        expirationTime: subscription.expirationTime ?? null,
        subscriptionJson: JSON.stringify(subscription),
        now
      });
  }

  removePushSubscription(endpoint: string): void {
    this.database
      .prepare("UPDATE push_subscriptions SET active = 0, updated_at = ? WHERE endpoint = ?")
      .run(Date.now(), endpoint);
  }

  listPushSubscriptions(): WebPushSubscription[] {
    const rows = this.database
      .prepare(
        `SELECT * FROM push_subscriptions
         WHERE active = 1
         ORDER BY updated_at DESC`
      )
      .all() as PushSubscriptionRow[];
    return rows.flatMap((row) => {
      try {
        const subscription = JSON.parse(row.subscription_json) as WebPushSubscription;
        return subscription.endpoint ? [subscription] : [];
      } catch {
        this.removePushSubscription(row.endpoint);
        return [];
      }
    });
  }

  getSetting(key: string): string | undefined {
    const row = this.database
      .prepare<[string], { value: string }>("SELECT value FROM settings WHERE key = ?")
      .get(key);
    return row?.value;
  }

  setSetting(key: string, value: string): void {
    this.database
      .prepare(
        `INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      )
      .run(key, value);
  }

  close(): void {
    this.database.close();
  }

  private migrate(): void {
    this.migrateSignalsSchema();
    this.migrateLiquidations();
    const existing = new Set(
      (this.database.prepare("PRAGMA table_info(signals)").all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    );
    const detectorTypeExisted = existing.has("detector_type");
    for (const [column, definition] of Object.entries(migrationColumns)) {
      if (!existing.has(column)) {
        this.database.exec(`ALTER TABLE signals ADD COLUMN ${column} ${definition}`);
      }
    }
    if (detectorTypeExisted) {
      this.database.exec(
        `UPDATE signals
         SET detector_type = CASE
           WHEN detector_type IN ('volume_price', 'liquidation_cascade') THEN detector_type
           ELSE 'volume_price'
         END`
      );
    } else {
      this.database.exec(
        `UPDATE signals
         SET detector_type = CASE
           WHEN type IN ('volume_price', 'liquidation_cascade') THEN type
           ELSE 'volume_price'
         END`
      );
    }
    this.database.exec(
      `UPDATE signals SET type = CASE WHEN direction = 'dump' THEN 'dump' ELSE 'pump' END`
    );
    this.database.exec(
      `UPDATE signals SET mode = CASE WHEN timeframe IN ('1m', '5m') THEN 'scalp' ELSE 'swing' END
       WHERE mode NOT IN ('scalp', 'swing')`
    );
    this.database.exec(
      `UPDATE signals SET strategy = CASE
         WHEN detector_type = 'liquidation_cascade' THEN 'liquidation_reversal'
         ELSE 'bollinger_breakout'
       END
       WHERE strategy NOT IN ('smc_sniper', 'bollinger_breakout', 'liquidation_reversal', 'min_max_liquidity_ob')`
    );
    this.database.exec(
      `UPDATE signals SET status = CASE
         WHEN status = 'closed_tp' THEN 'tp1_hit'
         WHEN status = 'closed_sl' THEN 'sl_hit'
         ELSE status
       END WHERE status IN ('closed_tp', 'closed_sl')`
    );
    this.database.exec(
      `CREATE INDEX IF NOT EXISTS idx_signals_mode ON signals(mode, type)`
    );
    this.database.exec(
      `CREATE INDEX IF NOT EXISTS idx_signals_mode_type ON signals(mode, type)`
    );
  }

  private migrateSignalsSchema(): void {
    const table = this.database
      .prepare<[string], { sql: string }>(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?"
      )
      .get("signals");
    if (!table?.sql || table.sql.includes("'min_max_liquidity_ob'")) return;

    const columns = (
      this.database.prepare("PRAGMA table_info(signals)").all() as Array<{ name: string }>
    ).map((column) => column.name);
    const schemaPath = path.join(moduleDirectory, "schema.sql");
    this.database.exec("PRAGMA foreign_keys = OFF");
    this.database.exec("BEGIN IMMEDIATE");
    try {
      for (const index of [
        "idx_signals_created_at",
        "idx_signals_symbol",
        "idx_signals_status",
        "idx_signals_mode",
        "idx_signals_strategy",
        "idx_signals_mode_type"
      ]) {
        this.database.exec(`DROP INDEX IF EXISTS ${index}`);
      }
      this.database.exec("ALTER TABLE signals RENAME TO signals_legacy");
      this.database.exec(readFileSync(schemaPath, "utf8"));
      const targetColumns = new Set(
        (this.database.prepare("PRAGMA table_info(signals)").all() as Array<{ name: string }>)
          .map((column) => column.name)
      );
      const copyColumns = columns.filter((column) => targetColumns.has(column));
      if (copyColumns.length > 0) {
        const columnList = copyColumns.map((column) => `"${column}"`).join(", ");
        this.database.exec(
          `INSERT INTO signals (${columnList}) SELECT ${columnList} FROM signals_legacy`
        );
      }
      this.database.exec("DROP TABLE signals_legacy");
      this.database.exec("COMMIT");
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    } finally {
      this.database.exec("PRAGMA foreign_keys = ON");
    }
  }

  private migrateLiquidations(): void {
    const tableSql =
      this.database
        .prepare<[string], { sql: string }>(
          "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?"
        )
        .get("liquidations")?.sql ?? "";
    const allowsLower = /'long'/.test(tableSql) && /'short'/.test(tableSql);
    const allowsUpper = /'LONG'/.test(tableSql) && /'SHORT'/.test(tableSql);
    this.liquidationSideCase = allowsUpper && !allowsLower ? "upper" : "lower";
    const existing = new Set(
      (this.database.prepare("PRAGMA table_info(liquidations)").all() as Array<{ name: string }>).map(
        (column) => column.name
      )
    );
    const columns: Record<string, string> = {
      qty: "REAL NOT NULL DEFAULT 0",
      usd_value: "REAL NOT NULL DEFAULT 0",
      timestamp: "INTEGER NOT NULL DEFAULT 0"
    };
    for (const [column, definition] of Object.entries(columns)) {
      if (!existing.has(column)) {
        this.database.exec(`ALTER TABLE liquidations ADD COLUMN ${column} ${definition}`);
      }
    }
    if (existing.has("created_at")) {
      this.database.exec(
        `UPDATE liquidations
         SET timestamp = COALESCE(NULLIF(timestamp, 0), created_at)
         WHERE timestamp = 0`
      );
    }
    if (existing.has("quantity")) {
      this.database.exec(
        `UPDATE liquidations
         SET qty = COALESCE(NULLIF(qty, 0), quantity)
         WHERE qty = 0`
      );
    }
    if (existing.has("amount")) {
      this.database.exec(
        `UPDATE liquidations
         SET qty = COALESCE(NULLIF(qty, 0), amount)
         WHERE qty = 0`
      );
    }
    if (existing.has("notional_usdt")) {
      this.database.exec(
        `UPDATE liquidations
         SET usd_value = COALESCE(NULLIF(usd_value, 0), notional_usdt)
         WHERE usd_value = 0`
      );
    }
    const normalizedSideExpression = this.liquidationSideCase === "upper" ? "UPPER(side)" : "LOWER(side)";
    this.database.exec(
      `UPDATE liquidations
       SET side = ${normalizedSideExpression},
           timestamp = COALESCE(NULLIF(timestamp, 0), strftime('%s', 'now') * 1000)
       WHERE side != ${normalizedSideExpression} OR timestamp = 0`
    );
    this.database.exec(
      `CREATE INDEX IF NOT EXISTS idx_liquidations_timestamp ON liquidations(timestamp DESC)`
    );
    this.database.exec(
      `CREATE INDEX IF NOT EXISTS idx_liquidations_symbol ON liquidations(symbol, timestamp DESC)`
    );
    this.database.exec(
      `DELETE FROM liquidations
       WHERE id NOT IN (
         SELECT id FROM liquidations
         ORDER BY timestamp DESC, id DESC
         LIMIT 500
       )`
    );
  }

  private mapSignal(row: SignalRow): TradingSignal {
    return {
      id: row.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      exchange: row.exchange,
      symbol: row.symbol,
      timeframe: row.timeframe,
      mode: row.mode ?? "scalp",
      direction: row.direction,
      type: row.type === "dump" ? "dump" : "pump",
      detectorType: row.detector_type === "liquidation_cascade" ? "liquidation_cascade" : "volume_price",
      strategy: row.strategy === "smc_sniper" ||
        row.strategy === "liquidation_reversal" ||
        row.strategy === "min_max_liquidity_ob"
        ? row.strategy
        : "bollinger_breakout",
      priority: row.priority ?? "normal",
      confidence: row.confidence,
      entryPrice: row.entry_price,
      stopLoss: row.stop_loss,
      tp1: row.tp1,
      tp2: row.tp2,
      tp3: row.tp3,
      atr: row.atr,
      rvol: row.rvol ?? row.volume_ratio,
      volumeRatio: row.volume_ratio,
      candleBodyRatio: row.candle_body_ratio ?? 0,
      btcTrend: row.btc_trend ?? "neutral",
      liquidationVolume60s: row.liquidation_volume_60s ?? 0,
      maePercent: row.mae_percent ?? 0,
      mfePercent: row.mfe_percent ?? 0,
      durationMinutes: row.duration_minutes ?? 0,
      expiresAt: row.expires_at ?? 0,
      priceChangePercent: row.price_change_percent,
      status: row.status,
      tpHit: row.tp_hit,
      metadata: this.parseMetadata(row.metadata)
    };
  }

  private parseMetadata(value: string): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  private mapLiquidation(row: LiquidationRow): LiquidationEvent {
    const timestamp = row.timestamp ?? row.created_at ?? 0;
    const quantity = row.qty ?? row.quantity ?? 0;
    const usdValue = row.usd_value ?? row.notional_usdt ?? 0;
    return {
      id: row.id,
      createdAt: timestamp,
      timestamp,
      exchange: row.exchange,
      symbol: row.symbol,
      side: row.side.toLowerCase() === "short" ? "short" : "long",
      price: row.price,
      quantity,
      qty: quantity,
      notionalUsdt: usdValue,
      usdValue
    };
  }
}
