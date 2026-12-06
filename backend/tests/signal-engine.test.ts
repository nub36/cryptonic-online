import { describe, expect, it, vi } from "vitest";
import {
  calculateAtr,
  calculateBollingerSnapshot,
  calculateCurrentVolumeRatio,
  calculateRsi,
  calculateWickRatio
} from "../src/signal-engine/indicators.js";
import {
  SignalEngine,
  selectSmcDirectionalCandidate,
  type SignalCandidate
} from "../src/signal-engine/signal-engine.js";
import { resolveSignalLifecycle } from "../src/signal-engine/signal-lifecycle.js";
import type {
  Candle,
  SignalContext,
  TerminalSettings,
  TradingMode,
  TradingSignal
} from "../src/types.js";

function settings(overrides: Partial<TerminalSettings> = {}): TerminalSettings {
  return {
    mode: "scalp",
    enabledExchanges: ["binance"],
    analysisTimeframes: ["1m", "5m"],
    maxTrackedSymbols: 100,
    min24hVolumeUsdt: 0,
    volumeSpikePercent: 180,
    priceImpulsePercent: 1.8,
    impulseCandles: 3,
    signalCooldownMinutes: 45,
    minLiquidationUsdt: 40_000,
    liquidationCascadeCount: 3,
    liquidationCascadeWindowSeconds: 60,
    ...overrides
  };
}

function candle(index: number, overrides: Partial<Candle> = {}): Candle {
  return {
    time: (index + 1) * 300_000,
    open: 100,
    high: 100.1,
    low: 99.9,
    close: 100,
    volume: 100,
    ...overrides
  };
}

function smcCandles(direction: "long" | "short" = "long"): Candle[] {
  const candles = Array.from({ length: 21 }, (_, index) => candle(index));
  if (direction === "long") {
    candles[20] = candle(20, { open: 100, close: 99, high: 100.1, low: 98.8 });
    candles.push(
      candle(21, { open: 99.2, close: 102, high: 102.2, low: 99 }),
      candle(22, { open: 102, close: 105, high: 105.2, low: 101.8 }),
      candle(23, { open: 105, close: 108, high: 108.2, low: 104.8 })
    );
    for (let index = 24; index < 40; index += 1) {
      const progress = index - 23;
      const close = 107.6 - progress * 0.15;
      candles.push(
        candle(index, {
          open: close + 0.35,
          close,
          high: close + 0.55,
          low: close - 0.15
        })
      );
    }
    candles.push(
      candle(40, { open: 102.4, close: 103.2, high: 103.8, low: 102.2 })
    );
    return candles;
  }

  candles[20] = candle(20, { open: 100, close: 101, high: 101.2, low: 99.9 });
  candles.push(
    candle(21, { open: 100.8, close: 98, high: 101, low: 97.8 }),
    candle(22, { open: 98, close: 95, high: 98.2, low: 94.8 }),
    candle(23, { open: 95, close: 92, high: 95.2, low: 91.8 })
  );
  for (let index = 24; index < 40; index += 1) {
    const progress = index - 23;
    const close = 92.4 + progress * 0.15;
    candles.push(
      candle(index, {
        open: close - 0.35,
        close,
        high: close + 0.15,
        low: close - 0.55
      })
    );
  }
  candles.push(
    candle(40, { open: 97.6, close: 96.8, high: 97.8, low: 96.2 })
  );
  return candles;
}

function bollingerCandles(direction: "long" | "short" = "long"): Candle[] {
  const candles = Array.from({ length: 60 }, (_, index) => candle(index));
  candles[59] = direction === "long"
    ? candle(59, { open: 100, close: 104, high: 104.5, low: 99.8, volume: 300 })
    : candle(59, { open: 100, close: 96, high: 100.2, low: 95.5, volume: 300 });
  return candles;
}

function liquidationCandles(direction: "long" | "short" = "long"): Candle[] {
  const candles = Array.from({ length: 60 }, (_, index) => {
    const close = direction === "long" ? 120 - index * 0.5 : 80 + index * 0.5;
    return candle(index, {
      open: direction === "long" ? close + 0.2 : close - 0.2,
      close,
      high: direction === "long" ? close + 0.25 : close + 0.05,
      low: direction === "long" ? close - 0.05 : close - 0.25
    });
  });
  candles[59] = direction === "long"
    ? candle(59, { open: 90, close: 89.8, high: 90.2, low: 85 })
    : candle(59, { open: 110, close: 110.2, high: 115, low: 109.8 });
  return candles;
}

function context(
  mode: TradingMode,
  direction: "pump" | "dump",
  liquidationVolume60s = 0
): SignalContext {
  return {
    btcTrend: direction === "pump" ? "bullish" : "bearish",
    btcChangePercent: direction === "pump" ? -0.2 : 0.2,
    liquidationVolume60s: {
      long: direction === "dump" ? liquidationVolume60s : 0,
      short: direction === "pump" ? liquidationVolume60s : 0
    }
  };
}

function candidateFixture(overrides: Partial<SignalCandidate> = {}): SignalCandidate {
  return {
    exchange: "binance",
    symbol: "BTC/USDT",
    timeframe: "5m",
    mode: "scalp",
    direction: "pump",
    type: "pump",
    detectorType: "volume_price",
    strategy: "smc_sniper",
    priority: "normal",
    confidence: 80,
    entryPrice: 100,
    stopLoss: 95,
    tp1: 105,
    tp2: 110,
    tp3: 115,
    atr: 5,
    rvol: 3,
    volumeRatio: 3,
    candleBodyRatio: 80,
    btcTrend: "neutral",
    liquidationVolume60s: 0,
    maePercent: 0,
    mfePercent: 0,
    durationMinutes: 0,
    expiresAt: 0,
    priceChangePercent: 0,
    metadata: {},
    ...overrides
  };
}

function signalFixture(overrides: Partial<TradingSignal> = {}): TradingSignal {
  return {
    id: "signal-1",
    createdAt: Date.now() - 60_000,
    updatedAt: Date.now() - 60_000,
    exchange: "binance",
    symbol: "BTC/USDT",
    timeframe: "5m",
    mode: "scalp",
    direction: "pump",
    type: "pump",
    detectorType: "volume_price",
    strategy: "smc_sniper",
    priority: "normal",
    confidence: 90,
    entryPrice: 100,
    stopLoss: 95,
    tp1: 105,
    tp2: 110,
    tp3: 115,
    atr: 5,
    rvol: 3,
    volumeRatio: 3,
    candleBodyRatio: 80,
    btcTrend: "neutral",
    liquidationVolume60s: 0,
    maePercent: 0,
    mfePercent: 0,
    durationMinutes: 0,
    expiresAt: Date.now() + 60_000,
    priceChangePercent: 0,
    status: "active",
    tpHit: 0,
    metadata: { breakevenStop: 100.1 },
    ...overrides
  };
}

describe("signal strategies", () => {
  it("confirms SMC Sniper with OB, FVG, Fibonacci pullback and exact reward targets", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings(), onSignal);
    const signal = engine.processCandles("binance", "BTC/USDT", "5m", smcCandles("long"));

    expect(signal).toBeDefined();
    expect(signal?.strategy).toBe("smc_sniper");
    expect(signal?.type).toBe("pump");
    expect(signal?.metadata).toMatchObject({
      touchesFairValueGap: true,
      positionManagement: "close_40_percent_at_tp1_close_40_percent_at_tp2_runner_20_percent",
      targetAllocation: { tp1: 40, tp2: 40, tp3: 20 }
    });
    expect(
      signal?.metadata.touchesOrderBlock === true ||
      signal?.metadata.touchesFairValueGap === true
    ).toBe(true);
    const risk = signal!.entryPrice - signal!.stopLoss;
    expect((signal!.tp1 - signal!.entryPrice) / risk).toBeGreaterThanOrEqual(1.5);
    expect((signal!.tp1 - signal!.entryPrice) / risk).toBeLessThanOrEqual(2.8);
    expect((signal!.tp2 - signal!.entryPrice) / risk).toBeGreaterThanOrEqual(3);
    expect((signal!.tp2 - signal!.entryPrice) / risk).toBeLessThanOrEqual(3.5);
    expect((signal!.tp3 - signal!.entryPrice) / risk).toBeGreaterThanOrEqual(4.499999);
    expect((signal!.tp3 - signal!.entryPrice) / risk).toBeLessThanOrEqual(5);
    expect(signal!.tp3).toBeGreaterThan(signal!.tp2);
    expect(signal!.metadata.targetSources).toMatchObject({ tp3: "impulse_projection" });
    expect(signal!.metadata.breakevenStop).toBeGreaterThan(signal!.entryPrice);
  });

  it("mirrors SMC Sniper rules for bearish setups", () => {
    const engine = new SignalEngine(settings(), vi.fn());
    const signal = engine.processCandles("binance", "BTC/USDT", "5m", smcCandles("short"));

    expect(signal?.strategy).toBe("smc_sniper");
    expect(signal?.type).toBe("dump");
    const risk = signal!.stopLoss - signal!.entryPrice;
    expect((signal!.entryPrice - signal!.tp1) / risk).toBeGreaterThanOrEqual(1.5);
    expect((signal!.entryPrice - signal!.tp1) / risk).toBeLessThanOrEqual(2.8);
    expect((signal!.entryPrice - signal!.tp2) / risk).toBeGreaterThanOrEqual(2.999999);
    expect((signal!.entryPrice - signal!.tp2) / risk).toBeLessThanOrEqual(3.5);
    expect((signal!.entryPrice - signal!.tp3) / risk).toBeGreaterThanOrEqual(4.499999);
    expect((signal!.entryPrice - signal!.tp3) / risk).toBeLessThanOrEqual(5);
    expect(signal!.metadata.breakevenStop).toBeLessThan(signal!.entryPrice);
  });

  it("uses SMC confidence first and resolves equal confidence with BTC or taker flow", () => {
    const lowerConfidence = candidateFixture({
      type: "pump",
      direction: "pump",
      confidence: 79,
      metadata: { takerDominance: 0.9 }
    });
    const higherConfidence = candidateFixture({
      type: "dump",
      direction: "dump",
      confidence: 80,
      metadata: { takerDominance: 0.1 }
    });
    expect(
      selectSmcDirectionalCandidate([lowerConfidence, higherConfidence], "scalp", "neutral")?.type
    ).toBe("dump");

    const long = candidateFixture({
      type: "pump",
      direction: "pump",
      confidence: 80,
      metadata: { takerDominance: 0.55 }
    });
    const short = candidateFixture({
      type: "dump",
      direction: "dump",
      confidence: 80,
      metadata: { takerDominance: 0.75 }
    });
    expect(selectSmcDirectionalCandidate([long, short], "scalp", "neutral")?.type).toBe("dump");
    expect(selectSmcDirectionalCandidate([long, short], "swing", "bullish")?.type).toBe("pump");
  });

  it("protects SMC breakeven at TP1 or 1.5R and exposes the BE stop", () => {
    const atTp1 = resolveSignalLifecycle(signalFixture(), 106);
    expect(atTp1.status).toBe("breakeven_protected");
    expect(atTp1.stopLoss).toBeCloseTo(100.1, 8);
    expect(atTp1.tpHit).toBe(1);

    const atRiskTarget = resolveSignalLifecycle(
      signalFixture({ tp1: 108, metadata: { breakevenStop: 100.25 } }),
      107.5
    );
    expect(atRiskTarget.status).toBe("breakeven_protected");
    expect(atRiskTarget.stopLoss).toBeCloseTo(100.25, 8);
    expect(atRiskTarget.tpHit).toBe(0);
  });

  it("confirms Bollinger Breakout after squeeze with RVOL and dense candle", () => {
    const engine = new SignalEngine(settings(), vi.fn());
    const signal = engine.processCandles("binance", "ETH/USDT", "5m", bollingerCandles("long"));

    expect(signal?.strategy).toBe("bollinger_breakout");
    expect(signal?.type).toBe("pump");
    expect(signal?.rvol).toBeGreaterThanOrEqual(2.5);
    expect(signal?.candleBodyRatio).toBeGreaterThanOrEqual(65);
    expect(signal?.metadata).toMatchObject({
      riskReward: { tp1: 2, tp2: 3.5 },
      riskBasis: "max_middle_distance_or_atr"
    });
    const risk = signal!.entryPrice - signal!.stopLoss;
    expect((signal!.tp1 - signal!.entryPrice) / risk).toBeCloseTo(2, 5);
    expect((signal!.tp2 - signal!.entryPrice) / risk).toBeCloseTo(3.5, 5);
  });

  it("confirms Liquidation Reversal only with cascade, extreme RSI and pin bar", () => {
    const engine = new SignalEngine(settings(), vi.fn());
    const candles = liquidationCandles("long");
    const signal = engine.processCandles(
      "binance",
      "BTC/USDT",
      "5m",
      candles,
      {
        btcTrend: "neutral",
        btcChangePercent: 0,
        liquidationVolume60s: { long: 50_000, short: 0 }
      }
    );

    expect(signal?.strategy).toBe("liquidation_reversal");
    expect(signal?.direction).toBe("liquidation_rebound");
    expect(signal?.liquidationVolume60s).toBe(50_000);
    expect(calculateRsi(candles)).toBeLessThanOrEqual(28);
    expect(calculateWickRatio(candles.at(-1)!, "pump")).toBeGreaterThanOrEqual(0.5);
    const risk = signal!.entryPrice - signal!.stopLoss;
    expect(signal!.tp1).toBeGreaterThan(signal!.entryPrice);
    expect((signal!.tp2 - signal!.entryPrice) / risk).toBeGreaterThanOrEqual(3);
  });

  it("mirrors Bollinger Breakout and Liquidation Reversal short rules", () => {
    const bollinger = new SignalEngine(settings(), vi.fn()).processCandles(
      "binance",
      "ETH/USDT",
      "5m",
      bollingerCandles("short")
    );
    expect(bollinger?.strategy).toBe("bollinger_breakout");
    expect(bollinger?.type).toBe("dump");
    const bollingerRisk = bollinger!.stopLoss - bollinger!.entryPrice;
    expect((bollinger!.entryPrice - bollinger!.tp1) / bollingerRisk).toBeCloseTo(2, 5);

    const liquidation = new SignalEngine(settings(), vi.fn()).processCandles(
      "binance",
      "ETH/USDT",
      "5m",
      liquidationCandles("short"),
      {
        btcTrend: "neutral",
        btcChangePercent: 0,
        liquidationVolume60s: { long: 0, short: 50_000 }
      }
    );
    expect(liquidation?.strategy).toBe("liquidation_reversal");
    expect(liquidation?.type).toBe("dump");
    expect(liquidation!.tp2).toBeLessThan(liquidation!.entryPrice);
  });

  it("enforces the swing BTC regime for altcoin strategy signals", () => {
    const bearishContext = context("swing", "dump", 0);
    const bearishEngine = new SignalEngine(
      settings({ mode: "swing", analysisTimeframes: ["15m", "1h"] }),
      vi.fn()
    );
    expect(
      bearishEngine.processCandles("binance", "ETH/USDT", "15m", bollingerCandles("long"), bearishContext)
    ).toBeUndefined();

    const bullishEngine = new SignalEngine(
      settings({ mode: "swing", analysisTimeframes: ["15m", "1h"] }),
      vi.fn()
    );
    expect(
      bullishEngine.processCandles(
        "binance",
        "ETH/USDT",
        "15m",
        bollingerCandles("long"),
        context("swing", "pump")
      )
    ).toBeDefined();
  });

  it("uses one 45-minute cooldown per symbol across strategies", () => {
    const onSignal = vi.fn();
    const engine = new SignalEngine(settings(), onSignal);
    expect(
      engine.processCandles("binance", "BTC/USDT", "5m", bollingerCandles("long"))
    ).toBeDefined();
    expect(
      engine.processCandles("kucoin", "BTC/USDT", "5m", bollingerCandles("short"))
    ).toBeUndefined();
    expect(onSignal).toHaveBeenCalledTimes(1);
  });
});

describe("indicators", () => {
  it("calculates current RVOL, Bollinger bands, RSI, ATR and wick ratios", () => {
    const data = bollingerCandles("long");
    expect(calculateCurrentVolumeRatio(data, 20)).toBe(3);
    expect(calculateBollingerSnapshot(data, data.length - 1)?.upper).toBeLessThan(104);
    expect(calculateRsi(data)).toBeGreaterThan(50);
    expect(calculateAtr(data, 14)).toBeGreaterThan(0);
    expect(calculateWickRatio(data.at(-1)!, "pump")).toBeGreaterThan(0);
  });
});
