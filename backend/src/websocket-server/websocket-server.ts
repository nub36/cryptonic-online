import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import type { BroadcastEvent } from "../market-data/market-data-service.js";
import { isAllowedOrigin } from "../security.js";
import { createLogger } from "../utils.js";

type Client = {
  socket: WebSocket;
  channels: Set<string>;
  alive: boolean;
  messageCount: number;
  messageWindowStartedAt: number;
};

export type RealtimeServerOptions = {
  allowedOrigins: readonly string[];
  maxConnectionsPerIp: number;
  messagesPerMinute: number;
  trustProxy?: boolean;
};

const allowedChannels = new Set(["signal", "liquidation", "market"]);

function rejectUpgrade(socket: Duplex, statusCode: number, message: string): void {
  socket.write(
    `HTTP/1.1 ${statusCode} ${message}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`
  );
  socket.destroy();
}

function requestIp(request: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = request.headers["x-forwarded-for"];
    const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    const first = value?.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.socket.remoteAddress ?? "unknown";
}

export class RealtimeServer {
  private readonly server: WebSocketServer;
  private readonly clients = new Set<Client>();
  private readonly connectionsByIp = new Map<string, number>();
  private heartbeat?: NodeJS.Timeout;
  private readonly logger = createLogger("websocket");

  constructor(
    httpServer: HttpServer,
    private readonly options: RealtimeServerOptions
  ) {
    this.server = new WebSocketServer({ noServer: true, maxPayload: 4_096 });
    httpServer.on("upgrade", (request, socket, head) => {
      const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
      if (pathname !== "/ws") {
        rejectUpgrade(socket, 404, "Not Found");
        return;
      }

      const origin = request.headers.origin;
      if (!isAllowedOrigin(origin, this.options.allowedOrigins)) {
        rejectUpgrade(socket, 403, "Forbidden");
        return;
      }

      const ip = requestIp(request, this.options.trustProxy ?? false);
      const activeConnections = this.connectionsByIp.get(ip) ?? 0;
      if (activeConnections >= this.options.maxConnectionsPerIp) {
        rejectUpgrade(socket, 429, "Too Many Requests");
        return;
      }

      this.connectionsByIp.set(ip, activeConnections + 1);
      let released = false;
      const releaseConnection = () => {
        if (released) return;
        released = true;
        const current = this.connectionsByIp.get(ip) ?? 1;
        if (current <= 1) this.connectionsByIp.delete(ip);
        else this.connectionsByIp.set(ip, current - 1);
      };

      this.server.handleUpgrade(request, socket, head, (websocket) => {
        websocket.once("close", releaseConnection);
        websocket.once("error", releaseConnection);
        this.server.emit("connection", websocket, request);
      });
    });
    this.server.on("connection", (socket) => this.onConnection(socket));
    this.heartbeat = setInterval(() => {
      for (const client of this.clients) {
        if (!client.alive) {
          client.socket.terminate();
          continue;
        }
        client.alive = false;
        client.socket.ping();
      }
    }, 30_000);
    this.heartbeat.unref();
  }

  broadcast(event: BroadcastEvent): void {
    const payload = JSON.stringify(event);
    for (const client of this.clients) {
      if (
        client.socket.readyState === client.socket.OPEN &&
        client.channels.has(event.type.split(":")[0])
      ) {
        client.socket.send(payload);
      }
    }
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const client of this.clients) client.socket.close();
    this.server.close();
    this.connectionsByIp.clear();
  }

  private onConnection(socket: WebSocket): void {
    const client: Client = {
      socket,
      channels: new Set(allowedChannels),
      alive: true,
      messageCount: 0,
      messageWindowStartedAt: Date.now()
    };
    this.clients.add(client);
    socket.on("pong", () => {
      client.alive = true;
    });
    socket.on("message", (buffer) => {
      const now = Date.now();
      if (now - client.messageWindowStartedAt >= 60_000) {
        client.messageWindowStartedAt = now;
        client.messageCount = 0;
      }
      client.messageCount += 1;
      if (client.messageCount > this.options.messagesPerMinute) {
        socket.close(1008, "Message rate limit exceeded");
        return;
      }

      try {
        const message = JSON.parse(buffer.toString()) as {
          type?: unknown;
          channels?: unknown;
        };
        if (
          message.type === "subscribe" &&
          Array.isArray(message.channels) &&
          message.channels.length <= allowedChannels.size
        ) {
          const channels = message.channels.filter(
            (channel): channel is string =>
              typeof channel === "string" && allowedChannels.has(channel)
          );
          client.channels = new Set(channels);
        }
      } catch {
        socket.send(JSON.stringify({ type: "error", payload: "Invalid JSON message" }));
      }
    });
    socket.on("close", () => this.clients.delete(client));
    socket.on("error", (error) => this.logger.warn("Client socket error", error.message));
    socket.send(JSON.stringify({ type: "connection:ready", payload: { timestamp: Date.now() } }));
  }
}
