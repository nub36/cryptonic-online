import {
  WebPushError,
  generateVAPIDKeys,
  sendNotification,
  setVapidDetails
} from "web-push";
import type { LiquidationEvent, TradingSignal, WebPushSubscription } from "../types.js";
import type { TerminalDatabase } from "../database/database.js";
import { assertPublicPushEndpoint } from "../security.js";

export type PushNotifierOptions = {
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject: string;
  siteUrl: string;
};

export type PushPayload = {
  title: string;
  body: string;
  icon: string;
  badge: string;
  tag: string;
  renotify: true;
  data: {
    url: string;
  };
};

const strategyLabels: Record<TradingSignal["strategy"], string> = {
  smc_sniper: "🎯 Smart Money",
  bollinger_breakout: "🚀 Пробой Волатильности",
  liquidation_reversal: "💥 Разворот Ликвидаций",
  min_max_liquidity_ob: "🎯 Min/Max Ликвидность"
};

function formatUsd(value: number): string {
  const maximumFractionDigits = Math.abs(value) > 0 && Math.abs(value) < 100 ? 2 : 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits
  }).format(value);
}

function formatPrice(value: number): string {
  const digits = value >= 1000 ? 2 : value >= 1 ? 2 : value >= 0.01 ? 4 : value >= 0.0001 ? 6 : 8;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function siteUrlWithQuery(siteUrl: string, query: Record<string, string>): string {
  const url = new URL(siteUrl);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url.toString();
}

export function buildLiquidationPushPayload(
  event: LiquidationEvent,
  siteUrl: string
): PushPayload {
  const side = event.side.toUpperCase();
  const usdValue = event.usdValue ?? event.notionalUsdt;
  const url = siteUrlWithQuery(siteUrl, {
    symbol: event.symbol,
    source: "liquidation",
    id: event.id
  });
  return {
    title: `💥 ${event.exchange}: Ликвидация ${side} ${formatUsd(usdValue)}`,
    body: `${event.symbol} @ ${formatPrice(event.price)}`,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: `liquidation-${event.id}`,
    renotify: true,
    data: { url }
  };
}

export function buildSignalPushPayload(
  signal: TradingSignal,
  siteUrl: string
): PushPayload {
  const url = siteUrlWithQuery(siteUrl, {
    symbol: signal.symbol,
    source: "signal",
    id: signal.id
  });
  return {
    title: `${strategyLabels[signal.strategy]}: ${signal.symbol}`,
    body: `Entry ${formatPrice(signal.entryPrice)} · TP1 ${formatPrice(signal.tp1)} · TP2 ${formatPrice(signal.tp2)}${typeof signal.tp3 === "number" && signal.tp3 !== signal.tp2 ? ` · TP3 ${formatPrice(signal.tp3)}` : ""} · SL ${formatPrice(signal.stopLoss)}`,
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: `signal-${signal.id}`,
    renotify: true,
    data: { url }
  };
}

export class PushNotifier {
  private readonly vapidPublicKey: string;
  private readonly siteUrl: string;

  constructor(
    private readonly database: TerminalDatabase,
    private readonly options: PushNotifierOptions
  ) {
    const configured =
      options.vapidPublicKey && options.vapidPrivateKey
        ? { publicKey: options.vapidPublicKey, privateKey: options.vapidPrivateKey }
        : undefined;
    const storedPublic = database.getSetting("web_push_vapid_public_key");
    const storedPrivate = database.getSetting("web_push_vapid_private_key");
    const stored =
      storedPublic && storedPrivate
        ? { publicKey: storedPublic, privateKey: storedPrivate }
        : undefined;
    const keys = configured ?? stored ?? generateVAPIDKeys();
    this.vapidPublicKey = keys.publicKey;
    this.siteUrl = options.siteUrl.replace(/\/$/, "");
    database.setSetting("web_push_vapid_public_key", keys.publicKey);
    database.setSetting("web_push_vapid_private_key", keys.privateKey);
    setVapidDetails(options.vapidSubject, keys.publicKey, keys.privateKey);
  }

  getPublicKey(): string {
    return this.vapidPublicKey;
  }

  async subscribe(subscription: WebPushSubscription): Promise<void> {
    await assertPublicPushEndpoint(subscription.endpoint);
    this.database.upsertPushSubscription(subscription);
  }

  unsubscribe(endpoint: string): void {
    this.database.removePushSubscription(endpoint);
  }

  async notifyLiquidation(event: LiquidationEvent): Promise<void> {
    await this.send(buildLiquidationPushPayload(event, this.siteUrl));
  }

  async notifySignal(signal: TradingSignal): Promise<void> {
    await this.send(buildSignalPushPayload(signal, this.siteUrl));
  }

  private async send(payload: PushPayload): Promise<void> {
    const subscriptions = this.database.listPushSubscriptions();
    await Promise.allSettled(
      subscriptions.map(async (subscription) => {
        try {
          await assertPublicPushEndpoint(subscription.endpoint);
          await sendNotification(subscription, JSON.stringify(payload), {
            TTL: 3_600,
            urgency: "high"
          });
        } catch (error) {
          if (
            (error instanceof WebPushError &&
              (error.statusCode === 404 || error.statusCode === 410)) ||
            (error instanceof Error &&
              (error.message === "Unsafe push endpoint" ||
                error.message === "Push endpoint resolves to a private address"))
          ) {
            this.database.removePushSubscription(subscription.endpoint);
          } else {
            console.warn("[web-push] notification failed", String(error));
          }
        }
      })
    );
  }
}
