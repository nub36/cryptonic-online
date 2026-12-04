import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  LiquidationEvent,
  SignalStats,
  SignalStatus,
  TradingSignal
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
  direction: TradingSignal["direction"];
  type: TradingSignal["type"];
  confidence: number;
  entry_price: number;
  stop_loss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  atr: number;
  volume_ratio: number;
  price_change_percent: number;
  status: SignalStatus;
  tp_hit: 0 | 1 | 2 | 3;
  metadata: string;
};

export class TerminalDatabase {
  private readonly database: Database.Database;

  constructor(databasePath: string) {
    if (databasePath !== ":memory:") {
      mkdirSync(path.dirname(databasePath), { recursive: true });
    }
    this.database = new Database(databasePath);
    this.database.pragma("journal_mode = WAL");
    this.database.pragma("foreign_keys = ON");
    const schemaPath = path.join(moduleDirectory, "schema.sql");
    const schema = readFileSync(schemaPath, "utf8");
    this.database.exec(schema);
  }

  insertSignal(signal: TradingSignal): void {
    this.database
      .prepare(
        `INSERT INTO signals (
          id, created_at, updated_at, exchange, symbol, timeframe, direction, type,
          confidence, entry_price, stop_loss, tp1, tp2, tp3, atr, volume_ratio,
          price_change_percent, status, tp_hit, metadata
        ) VALUES (
          @id, @createdAt, @updatedAt, @exchange, @symbol, @timeframe, @direction, @type,
          @confidence, @entryPrice, @stopLoss, @tp1, @tp2, @tp3, @atr, @volumeRatio,
          @priceChangePercent, @status, @tpHit, @metadata
        )`
      )
      .run({ ...signal, metadata: JSON.stringify(signal.metadata) });
  }

  updateSignalStatus(id: string, status: SignalStatus, tpHit: 0 | 1 | 2 | 3 = 0): void {
    this.database
      .prepare("UPDATE signals SET status = ?, tp_hit = ?, updated_at = ? WHERE id = ?")
      .run(status, tpHit, Date.now(), id);
  }

  listSignals(options: {
    limit?: number;
    offset?: number;
    exchange?: string;
    symbol?: string;
    direction?: string;
    status?: SignalStatus;
    timeframe?: string;
  } = {}): TradingSignal[] {
    const conditions: string[] = [];
    const params: Record<string, unknown> = {};
    for (const key of ["exchange", "symbol", "direction", "status", "timeframe"] as const) {
      const value = options[key];
      if (value) {
        conditions.push(`${key} = @${key}`);
        params[key] = value;
      }
    }
    params.limit = Math.min(options.limit ?? 100, 500);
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
      .prepare<[], SignalRow>("SELECT * FROM signals WHERE status = 'active' ORDER BY created_at DESC")
      .all();
    return rows.map((row) => this.mapSignal(row));
  }

  getSignalStats(): SignalStats {
    const row = this.database
      .prepare<[], { total: number; active: number; wins: number; losses: number; pnl_percent: number; average_rr: number }>(
        `SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN status = 'closed_tp' THEN 1 ELSE 0 END) AS wins,
          SUM(CASE WHEN status = 'closed_sl' THEN 1 ELSE 0 END) AS losses,
          COALESCE(SUM(CASE
            WHEN status = 'closed_tp' AND direction IN ('pump', 'liquidation_rebound') THEN (tp1 - entry_price) / entry_price * 100
            WHEN status = 'closed_tp' AND direction = 'dump' THEN (entry_price - tp1) / entry_price * 100
            WHEN status = 'closed_sl' AND direction IN ('pump', 'liquidation_rebound') THEN (stop_loss - entry_price) / entry_price * 100
            WHEN status = 'closed_sl' AND direction = 'dump' THEN (entry_price - stop_loss) / entry_price * 100
            ELSE 0 END), 0) AS pnl_percent,
          COALESCE(AVG(CASE
            WHEN direction IN ('pump', 'liquidation_rebound') THEN (tp2 - entry_price) / ABS(entry_price - stop_loss)
            WHEN direction = 'dump' THEN (entry_price - tp2) / ABS(entry_price - stop_loss)
            ELSE 0 END), 0) AS average_rr
        FROM signals`
      )
      .get();
    const decided = (row?.wins ?? 0) + (row?.losses ?? 0);
    return {
      total: row?.total ?? 0,
      active: row?.active ?? 0,
      wins: row?.wins ?? 0,
      losses: row?.losses ?? 0,
      winRate: decided > 0 ? round(((row?.wins ?? 0) / decided) * 100, 2) : 0,
      pnlPercent: round(row?.pnl_percent ?? 0, 2),
      averageRR: round(row?.average_rr ?? 0, 2)
    };
  }

  insertLiquidation(event: LiquidationEvent): void {
    this.database
      .prepare(
        `INSERT OR IGNORE INTO liquidations
          (id, created_at, exchange, symbol, side, price, quantity, notional_usdt)
         VALUES (@id, @createdAt, @exchange, @symbol, @side, @price, @quantity, @notionalUsdt)`
      )
      .run(event);
  }

  listLiquidations(options: { limit?: number; symbol?: string; exchange?: string } = {}): LiquidationEvent[] {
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
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const rows = this.database
      .prepare(`SELECT * FROM liquidations ${where} ORDER BY created_at DESC LIMIT @limit`)
      .all(params) as Array<
      Omit<LiquidationEvent, "createdAt" | "notionalUsdt"> & {
        created_at: number;
        notional_usdt: number;
      }
    >;
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      exchange: row.exchange,
      symbol: row.symbol,
      side: row.side,
      price: row.price,
      quantity: row.quantity,
      notionalUsdt: row.notional_usdt
    }));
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

  private mapSignal(row: SignalRow): TradingSignal {
    return {
      id: row.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      exchange: row.exchange,
      symbol: row.symbol,
      timeframe: row.timeframe,
      direction: row.direction,
      type: row.type,
      confidence: row.confidence,
      entryPrice: row.entry_price,
      stopLoss: row.stop_loss,
      tp1: row.tp1,
      tp2: row.tp2,
      tp3: row.tp3,
      atr: row.atr,
      volumeRatio: row.volume_ratio,
      priceChangePercent: row.price_change_percent,
      status: row.status,
      tpHit: row.tp_hit,
      metadata: JSON.parse(row.metadata) as Record<string, unknown>
    };
  }
}
