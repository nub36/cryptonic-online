import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { RealtimeServer } from "../src/websocket-server/websocket-server.js";

type Harness = {
  server: Server;
  realtime: RealtimeServer;
  url: string;
};

const cleanup: Harness[] = [];

async function createHarness(): Promise<Harness> {
  const server = createServer();
  const realtime = new RealtimeServer(server, {
    allowedOrigins: ["https://cryptonic.online"],
    maxConnectionsPerIp: 2,
    messagesPerMinute: 2,
    trustProxy: false
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const harness = {
    server,
    realtime,
    url: `ws://127.0.0.1:${address.port}/ws`
  };
  cleanup.push(harness);
  return harness;
}

async function closeHarness(harness: Harness): Promise<void> {
  harness.realtime.close();
  harness.server.closeAllConnections?.();
  await new Promise<void>((resolve) => harness.server.close(() => resolve()));
}

afterEach(async () => {
  for (const harness of cleanup.splice(0)) await closeHarness(harness);
});

describe("websocket security", () => {
  it("rejects disallowed browser origins", async () => {
    const harness = await createHarness();
    const result = await new Promise<number | "open">((resolve) => {
      const socket = new WebSocket(harness.url, { origin: "https://evil.example" });
      socket.once("open", () => resolve("open"));
      socket.once("unexpected-response", (_request, response) => resolve(response.statusCode ?? 0));
      socket.once("error", () => undefined);
    });
    expect(result).toBe(403);
  });

  it("accepts configured origins and rate limits client messages", async () => {
    const harness = await createHarness();
    const socket = new WebSocket(harness.url, { origin: "https://cryptonic.online" });
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });

    const closed = new Promise<number>((resolve) => {
      socket.once("close", (code) => resolve(code));
    });
    socket.send(JSON.stringify({ type: "subscribe", channels: ["signal"] }));
    socket.send(JSON.stringify({ type: "subscribe", channels: ["market"] }));
    socket.send(JSON.stringify({ type: "subscribe", channels: ["liquidation"] }));
    expect(await closed).toBe(1008);
  });
});
