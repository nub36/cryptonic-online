import type { Candle, ExchangeName, MarketFilters, MarketSnapshot, Timeframe } from "../types.js";
import { createLogger, uniqueBy } from "../utils.js";
import { ExchangeConnector } from "./exchange-connector.js";

export class ExchangeManager {
  private readonly connectors = new Map<ExchangeName, ExchangeConnector>();
  private readonly logger = createLogger("exchange-manager");

  constructor(enabledExchanges: string[]) {
    for (const name of enabledExchanges as ExchangeName[]) {
      this.connectors.set(name, new ExchangeConnector(name));
    }
    if (this.connectors.size === 0) throw new Error("At least one exchange must be enabled");
  }

  async refreshMarkets(min24hVolumeUsdt: number, maxSymbols: number): Promise<MarketSnapshot[]> {
    const results = await Promise.allSettled(
      [...this.connectors.values()].map((connector) => connector.getMarketSnapshots(min24hVolumeUsdt))
    );
    const snapshots = results.flatMap((result) => {
      if (result.status === "rejected") {
        this.logger.warn("Market refresh failed", String(result.reason));
        return [];
      }
      return result.value;
    });
    return this.rankSnapshots(snapshots, maxSymbols);
  }

  async getCandles(
    exchangeName: ExchangeName,
    symbol: string,
    timeframe: Timeframe,
    limit = 120
  ): Promise<Candle[]> {
    const connector = this.connectors.get(exchangeName);
    if (!connector) throw new Error(`Exchange is not enabled: ${exchangeName}`);
    return connector.getCandles(symbol, timeframe, limit);
  }

  filterMarkets(snapshots: MarketSnapshot[], filters: MarketFilters): MarketSnapshot[] {
    const query = filters.search?.trim().toLowerCase();
    return snapshots.filter((snapshot) => {
      if (filters.exchange && snapshot.exchange !== filters.exchange) return false;
      if (filters.min24hVolumeUsdt && snapshot.quoteVolume24h < filters.min24hVolumeUsdt) return false;
      if (
        filters.minVolatilityPercent &&
        Math.abs(snapshot.priceChangePercent24h) < filters.minVolatilityPercent
      ) {
        return false;
      }
      if (query && !snapshot.symbol.toLowerCase().includes(query)) return false;
      return true;
    }).slice(0, Math.min(filters.limit ?? 100, 250));
  }

  async close(): Promise<void> {
    await Promise.allSettled([...this.connectors.values()].map((connector) => connector.close()));
  }

  private rankSnapshots(snapshots: MarketSnapshot[], maxSymbols: number): MarketSnapshot[] {
    const volumeByBase = new Map<string, number>();
    for (const snapshot of snapshots) {
      volumeByBase.set(snapshot.base, (volumeByBase.get(snapshot.base) ?? 0) + snapshot.quoteVolume24h);
    }
    const topBases = new Set(
      [...volumeByBase.entries()]
        .sort((left, right) => right[1] - left[1])
        .slice(0, maxSymbols)
        .map(([base]) => base)
    );
    return uniqueBy(
      snapshots
        .filter((snapshot) => topBases.has(snapshot.base))
        .sort((left, right) => right.quoteVolume24h - left.quoteVolume24h),
      (snapshot) => `${snapshot.exchange}:${snapshot.symbol}`
    );
  }
}
