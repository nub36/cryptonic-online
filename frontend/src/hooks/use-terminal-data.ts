import { useEffect } from "react";
import { apiGet } from "../lib/api";
import { formatPrice } from "../lib/format";
import { LARGE_LIQUIDATION_USD, liquidationUsdValue } from "../lib/notifications";
import { playNotificationSound } from "../lib/notification-sound";
import { useTerminalStore } from "../stores/terminal-store";
import type {
  LiquidationEvent,
  MarketEvent,
  MarketSnapshot,
  SignalStats,
  TerminalSettings,
  TradingSignal
} from "../types";

type ServerEvent = {
  type: string;
  payload: unknown;
};

export function useTerminalData(): void {
  useEffect(() => {
    const store = useTerminalStore.getState();
    void Promise.all([
      apiGet<MarketSnapshot[]>("/api/markets?limit=100"),
      apiGet<TradingSignal[]>("/api/signals?limit=100"),
      apiGet<LiquidationEvent[]>("/api/liquidations?limit=500&min_usd=5000"),
      apiGet<SignalStats>("/api/stats"),
      apiGet<TerminalSettings>("/api/settings")
    ])
      .then(([markets, signals, liquidations, stats, settings]) => {
        store.setMarkets(markets);
        if (store.markets.length === 0 && markets.length > 0) {
          store.selectMarket({
            exchange: markets[0].exchange,
            symbol: markets[0].symbol,
            timeframe: store.filters.timeframe
          });
        }
        store.setSignals(signals);
        store.setLiquidations(liquidations);
        store.setStats(stats);
        store.setSettings(settings);
      })
      .catch((error: Error) => {
        store.pushToast({
          title: "API недоступно",
          message: error.message,
          tone: "danger"
        });
      });

    let socket: WebSocket | undefined;
    let reconnectTimer: number | undefined;
    let attempt = 0;
    let closed = false;

    const connect = () => {
      const configured = import.meta.env.VITE_WS_URL as string | undefined;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(configured ?? `${protocol}//${window.location.host}/ws`);

      socket.onopen = () => {
        attempt = 0;
        useTerminalStore.getState().setConnected(true);
        socket?.send(
          JSON.stringify({
            type: "subscribe",
            channels: ["signal", "liquidation", "market"]
          })
        );
      };
      socket.onclose = () => {
        useTerminalStore.getState().setConnected(false);
        if (closed) return;
        const delay = Math.min(15_000, 750 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };
      socket.onerror = () => socket?.close();
      socket.onmessage = (message) => {
        const event = JSON.parse(message.data) as ServerEvent;
        const current = useTerminalStore.getState();
        if (event.type === "signal:new") {
          const signal = event.payload as TradingSignal;
          const isNew = current.addSignal(signal);
          if (isNew && current.activeStrategies[signal.strategy]) {
            if (current.soundEnabled) playNotificationSound(signal.type === "dump" ? "danger" : "success");
            current.pushToast({
              title: signal.type === "dump" ? "Новый dump-сигнал" : "Новый pump-сигнал",
              message: `${signal.symbol} · Entry ${formatPrice(signal.entryPrice)}`,
              tone: signal.type === "dump" ? "danger" : "success"
            });
          }
        } else if (event.type === "signal:update") {
          current.updateSignal(event.payload as TradingSignal);
        } else if (event.type === "market:event") {
          current.addMarketEvent(event.payload as MarketEvent);
        } else if (event.type === "liquidation:new") {
          const liquidation = event.payload as LiquidationEvent;
          const isNew = current.addLiquidation(liquidation);
          const usdValue = liquidationUsdValue(liquidation);
          if (isNew && usdValue >= LARGE_LIQUIDATION_USD) {
            if (current.soundEnabled) {
              playNotificationSound(liquidation.side === "long" ? "danger" : "success");
            }
            current.pushToast({
              title: "Крупная ликвидация",
              message: `${liquidation.symbol} · ${formatPrice(liquidation.price)}`,
              tone: liquidation.side === "long" ? "danger" : "success"
            });
          }
        } else if (event.type === "market:snapshot") {
          const incoming = event.payload as MarketSnapshot[];
          const shouldAutoSelect = current.markets.length === 0 && incoming.length > 0;
          current.setMarkets(incoming);
          if (shouldAutoSelect) {
            current.selectMarket({
              exchange: incoming[0].exchange,
              symbol: incoming[0].symbol,
              timeframe: current.filters.timeframe
            });
          }
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, []);
}
