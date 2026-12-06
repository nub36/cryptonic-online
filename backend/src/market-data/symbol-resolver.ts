import type { Candle } from "../types.js";

const QUOTES = ["USDT", "USDC", "BUSD", "USD", "BTC", "ETH"] as const;
const NON_PREFIX_BASES = new Set([
  "BTC",
  "ETH",
  "BNB",
  "SOL",
  "XRP",
  "ADA",
  "DOGE",
  "USDT",
  "USDC",
  "BUSD",
  "FDUSD",
  "TUSD",
  "DAI",
  "USD"
]);

export function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase().replace(/[\s_-]/g, "");
}

function splitSymbol(symbol: string): { base: string; quote: string } | undefined {
  const compact = normalizeSymbol(symbol);
  const slashParts = compact.split("/");
  if (slashParts.length === 2 && slashParts[0] && slashParts[1]) {
    return { base: slashParts[0], quote: slashParts[1] };
  }

  for (const quote of QUOTES) {
    if (compact.endsWith(quote) && compact.length > quote.length) {
      return { base: compact.slice(0, -quote.length), quote };
    }
  }
  return undefined;
}

export function buildSymbolCandidates(symbol: string): string[] {
  const raw = symbol.trim().toUpperCase();
  if (!raw) return [];

  const parts = splitSymbol(raw);
  if (!parts) return [raw];

  const { base, quote } = parts;
  const baseVariants = [base];
  if (!base.startsWith("1000") && !NON_PREFIX_BASES.has(base)) baseVariants.push(`1000${base}`);
  if (base.startsWith("1000") && base.length > 4) baseVariants.push(base.slice(4));

  const candidates = [
    raw,
    ...baseVariants.flatMap((baseVariant) => [
      `${baseVariant}/${quote}`,
      `${baseVariant}${quote}`
    ])
  ];
  return [...new Set(candidates.filter(Boolean))];
}

export function normalizeCandles(candles: Candle[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const candle of candles) {
    const values = [candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume];
    if (
      candle.time <= 0 ||
      values.some((value) => !Number.isFinite(value)) ||
      candle.open <= 0 ||
      candle.high <= 0 ||
      candle.low <= 0 ||
      candle.close <= 0 ||
      candle.volume < 0
    ) {
      continue;
    }
    byTime.set(candle.time, candle);
  }
  return [...byTime.values()].sort((left, right) => left.time - right.time);
}
