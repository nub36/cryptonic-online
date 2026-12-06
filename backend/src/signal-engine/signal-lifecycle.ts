import type { SignalStatus, TradingSignal } from "../types.js";

export interface SignalLifecycleUpdate {
  status: SignalStatus;
  tpHit: 0 | 1 | 2 | 3;
  stopLoss: number;
  maePercent: number;
  mfePercent: number;
  durationMinutes: number;
  changed: boolean;
}

export function resolveSignalLifecycle(
  signal: TradingSignal,
  price: number,
  now = Date.now()
): SignalLifecycleUpdate {
  const isLong = signal.direction !== "dump";
  const favorableMove = isLong ? price - signal.entryPrice : signal.entryPrice - price;
  const adverseMove = isLong ? signal.entryPrice - price : price - signal.entryPrice;
  const mfePercent = Math.max(signal.mfePercent, (favorableMove / signal.entryPrice) * 100);
  const maePercent = Math.max(signal.maePercent, (adverseMove / signal.entryPrice) * 100);
  const durationMinutes = (now - signal.createdAt) / 60_000;
  const hitStop = isLong ? price <= signal.stopLoss : price >= signal.stopLoss;
  const hitTp3 = isLong ? price >= signal.tp3 : price <= signal.tp3;
  const hitTp2 = isLong ? price >= signal.tp2 : price <= signal.tp2;
  const hitTp1 = isLong ? price >= signal.tp1 : price <= signal.tp1;
  const riskDistance = Math.abs(signal.entryPrice - signal.stopLoss);
  const rMultiple = riskDistance > 0 ? favorableMove / riskDistance : 0;
  const metadataBreakevenStop = signal.metadata.breakevenStop;
  const breakevenStop = typeof metadataBreakevenStop === "number"
    ? metadataBreakevenStop
    : signal.entryPrice + (isLong ? 1 : -1) * Math.max(signal.atr * 0.05, signal.entryPrice * 0.0001);
  const shouldProtectBreakeven = signal.status === "active" && (
    (signal.strategy === "smc_sniper" && (hitTp1 || rMultiple >= 1.5)) ||
    (signal.strategy === "min_max_liquidity_ob" && (hitTp1 || rMultiple >= 1))
  );

  let status = signal.status;
  let tpHit = signal.tpHit;
  let stopLoss = signal.stopLoss;
  if (signal.status === "active" && signal.expiresAt > 0 && now > signal.expiresAt) {
    status = "expired";
  } else if (
    (signal.status === "active" || signal.status === "breakeven_protected") &&
    hitStop
  ) {
    status = "sl_hit";
  } else if (shouldProtectBreakeven) {
    status = "breakeven_protected";
    stopLoss = breakevenStop;
    if (hitTp1) tpHit = 1;
  } else if (hitTp2) {
    status = "tp2_hit";
    tpHit = hitTp3 ? 3 : 2;
  } else if (signal.status === "active" && hitTp1) {
    status = "tp1_hit";
    tpHit = 1;
  }

  const changed =
    status !== signal.status ||
    tpHit !== signal.tpHit ||
    stopLoss !== signal.stopLoss ||
    maePercent !== signal.maePercent ||
    mfePercent !== signal.mfePercent ||
    durationMinutes !== signal.durationMinutes;
  return { status, tpHit, stopLoss, maePercent, mfePercent, durationMinutes, changed };
}
