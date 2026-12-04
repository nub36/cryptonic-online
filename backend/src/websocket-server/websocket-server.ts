import type { Server as HttpServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import type { BroadcastEvent } from "../market-data/market-data-service.js";
import { createLogger } from "../utils.js";

type Client = {
  socket: WebSocket;
  channels: Set<string>;
  alive: boolean;
};

export class RealtimeServer {
  private readonly server: WebSocketServer;
  private readonly clients = new Set<Client>();
  private heartbeat?: NodeJS.Timeout;
  private readonly logger = createLogger("websocket");

  constructor(httpServer: HttpServer) {
    this.server = new WebSocketServer({ noServer: true });
    httpServer.on("upgrade", (request, socket, head) => {
      const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
      if (pathname !== "/ws") {
        socket.destroy();
        return;
      }
      this.server.handleUpgrade(request, socket, head, (websocket) => {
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
  }

  private onConnection(socket: WebSocket): void {
    const client: Client = {
      socket,
      channels: new Set(["signal", "liquidation", "market"]),
      alive: true
    };
    this.clients.add(client);
    socket.on("pong", () => {
      client.alive = true;
    });
    socket.on("message", (buffer) => {
      try {
        const message = JSON.parse(buffer.toString()) as {
          type?: string;
          channels?: string[];
        };
        if (message.type === "subscribe" && Array.isArray(message.channels)) {
          client.channels = new Set(message.channels);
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
