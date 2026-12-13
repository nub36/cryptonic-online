import cors from "@fastify/cors";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import {
  ApiRateLimiter,
  isAllowedOrigin,
  isSafePushEndpoint,
  registerSecurity,
  securityHeaders
} from "../src/security.js";

const rateLimits = {
  windowMs: 60_000,
  generalMax: 2,
  mutationMax: 2,
  exportMax: 2,
  candleMax: 2
};

describe("security middleware", () => {
  it("sets browser security headers and HSTS behind TLS", async () => {
    const app = Fastify();
    registerSecurity(app, {
      allowedOrigins: ["https://cryptonic.online"],
      isProduction: true,
      rateLimits
    });
    app.get("/api/health", async () => ({ ok: true }));

    const response = await app.inject({
      method: "GET",
      url: "/api/health",
      headers: { origin: "https://cryptonic.online" }
    });

    expect(response.statusCode).toBe(200);
    for (const [name, value] of Object.entries(securityHeaders)) {
      expect(response.headers[name.toLowerCase()]).toBe(value);
    }
    expect(response.headers["strict-transport-security"]).toBe(
      "max-age=31536000; includeSubDomains"
    );
    expect(response.headers["cache-control"]).toBe("no-store");
    await app.close();
  });

  it("allows only configured CORS origins", async () => {
    const app = Fastify();
    await app.register(cors, {
      origin: ["https://cryptonic.online"],
      credentials: false,
      methods: ["GET", "POST", "PATCH", "OPTIONS"],
      allowedHeaders: ["Accept", "Content-Type"]
    });
    app.get("/api/test", async () => ({ ok: true }));

    const allowed = await app.inject({
      method: "GET",
      url: "/api/test",
      headers: { origin: "https://cryptonic.online" }
    });
    expect(allowed.headers["access-control-allow-origin"]).toBe("https://cryptonic.online");

    const denied = await app.inject({
      method: "GET",
      url: "/api/test",
      headers: { origin: "https://evil.example" }
    });
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });

  it("rate limits repeated requests per client", async () => {
    const app = Fastify();
    registerSecurity(app, {
      allowedOrigins: ["https://cryptonic.online"],
      isProduction: false,
      rateLimits
    });
    app.get("/api/test", async () => ({ ok: true }));

    expect((await app.inject("/api/test")).statusCode).toBe(200);
    expect((await app.inject("/api/test")).statusCode).toBe(200);
    const blocked = await app.inject("/api/test");
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers["retry-after"]).toBeTruthy();
    await app.close();
  });

  it("normalizes and checks browser origins", () => {
    expect(isAllowedOrigin(undefined, ["https://cryptonic.online"])).toBe(true);
    expect(isAllowedOrigin("https://cryptonic.online", ["https://cryptonic.online"])).toBe(true);
    expect(isAllowedOrigin("https://evil.example", ["https://cryptonic.online"])).toBe(false);
    expect(isAllowedOrigin("https://cryptonic.online/path", ["https://cryptonic.online"])).toBe(false);
  });

  it("rejects private and insecure Web Push endpoints", () => {
    expect(isSafePushEndpoint("https://push.example.test/sub-1")).toBe(true);
    expect(isSafePushEndpoint("http://push.example.test/sub-1")).toBe(false);
    expect(isSafePushEndpoint("https://127.0.0.1/sub-1")).toBe(false);
    expect(isSafePushEndpoint("https://localhost/sub-1")).toBe(false);
    expect(isSafePushEndpoint("https://user:pass@push.example.test/sub-1")).toBe(false);
  });

  it("computes deterministic fixed-window limits", () => {
    const limiter = new ApiRateLimiter(rateLimits);
    const request = {
      method: "GET",
      url: "/api/health",
      ip: "127.0.0.1"
    } as never;
    expect(limiter.consume(request, 1_000).remaining).toBe(1);
    expect(limiter.consume(request, 1_000).remaining).toBe(0);
    expect(limiter.consume(request, 1_000).allowed).toBe(false);
    expect(limiter.consume(request, 62_000).allowed).toBe(true);
  });
});
