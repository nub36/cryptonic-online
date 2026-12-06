import ccxt, { type Exchange } from "ccxt";
import type { Candle, ExchangeName, MarketSnapshot, Timeframe } from "../types.js";
import { buildSymbolCandidates, normalizeSymbol } from "../market-data/symbol-resolver.js";
import { createLogger, round } from "../utils.js";

const exchangeConstructors: Record<ExchangeName, new () => Exchange> = {
  binance: ccxt.binance,
  kucoin: ccxt.kucoin,
  gateio: ccxt.gate,
  bingx: ccxt.bingx
};

export class ExchangeConnector {
  readonly name: ExchangeName;
  private readonly exchange: Exchange;
  private readonly logger = createLogger("exchange");

  constructor(name: ExchangeName) {
    const ExchangeConstructor = exchangeConstructors[name];
    if (!ExchangeConstructor) throw new Error(`Unsupported exchange: ${name}`);
    this.name = name;
    this.exchange = new ExchangeConstructor();
    this.exchange.enableRateLimit = true;
    this.exchange.timeout = 15_000;
  }

  async getMarketSnapshots(min24hVolumeUsdt: number): Promise<MarketSnapshot[]> {
    await this.exchange.loadMarkets();
    const tickers = await this.exchange.fetchTickers();
    const now = Date.now();

    return Object.values(tickers)
      .filter((ticker) => {
        const market = ticker.symbol ? this.exchange.market(ticker.symbol) : undefined;
        return (
          market?.active !== false &&
          market?.quote === "USDT" &&
          typeof ticker.last === "number" &&
          ticker.last > 0 &&
          (ticker.quoteVolume ?? 0) >= min24hVolumeUsdt
        );
      })
      .map((ticker) => {
        const market = this.exchange.market(ticker.symbol!);
        const bid = ticker.bid ?? ticker.last!;
        const ask = ticker.ask ?? ticker.last!;
        const midpoint = (bid + ask) / 2;
        return {
          exchange: this.name,
          symbol: ticker.symbol!,
          base: market.base,
          quote: market.quote,
          lastPrice: round(ticker.last!, 8),
          priceChangePercent24h: round(ticker.percentage ?? 0, 4),
          quoteVolume24h: Math.round(ticker.quoteVolume ?? 0),
          spreadBps: midpoint > 0 ? round(((ask - bid) / midpoint) * 10_000, 2) : 0,
          timestamp: ticker.timestamp ?? now
        };
      });
  }

  async getCandles(symbol: string, timeframe: Timeframe, limit = 120): Promise<Candle[]> {
    await this.exchange.loadMarkets();
    const resolvedSymbol = this.resolveMarketSymbol(symbol);
    const rows = await this.exchange.fetchOHLCV(resolvedSymbol, timeframe, undefined, limit);
    return rows.map(([time, open, high, low, close, volume]) => ({
      time: Math.floor(Number(time) / 1000),
      open: Number(open),
      high: Number(high),
      low: Number(low),
      close: Number(close),
      volume: Number(volume)
    }));
  }

  private resolveMarketSymbol(symbol: string): string {
    const markets = Object.values(this.exchange.markets ?? {});
    for (const candidate of buildSymbolCandidates(symbol)) {
      if (this.exchange.markets?.[candidate]) return candidate;
      const normalizedCandidate = normalizeSymbol(candidate);
      const match = markets.find(
        (market) =>
          normalizeSymbol(market.symbol ?? "") === normalizedCandidate ||
          normalizeSymbol(String(market.id ?? "")) === normalizedCandidate
      );
      if (match?.symbol) return match.symbol;
    }
    return symbol;
  }

  async close(): Promise<void> {
    await this.exchange.close().catch((error: unknown) => {
      this.logger.warn(`Failed to close ${this.name}`, String(error));
    });
  }
}
