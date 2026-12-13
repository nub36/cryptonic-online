import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { FastifyInstance, FastifyRequest } from "fastify";

export type RateLimitOptions = {
  windowMs: number;
  generalMax: number;
  mutationMax: number;
  exportMax: number;
  candleMax: number;
};

export type SecurityOptions = {
  allowedOrigins: readonly string[];
  isProduction: boolean;
  rateLimits: RateLimitOptions;
};

export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
};

type RateLimitBucket = {
  count: number;
  resetAt: number;
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "script-src-attr 'none'",
  "style-src 'self' https://fonts.googleapis.com",
  "style-src-elem 'self' https://fonts.googleapis.com",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "upgrade-insecure-requests"
].join("; ");

export const securityHeaders: Readonly<Record<string, string>> = {
  "Content-Security-Policy": CSP,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Permitted-Cross-Domain-Policies": "none"
};

function isPrivateAddress(address: string): boolean {
  const host = address.split("%")[0].toLowerCase();
  if (host === "::" || host === "::1") return true;
  if (/^(fc|fd|fe[89ab]|ff)/.test(host)) return true;
  if (host.startsWith("::ffff:")) return isPrivateAddress(host.slice(7));
  if (isIP(host) !== 4) return false;
  const octets = host.split(".").map(Number);
  return (
    octets[0] === 0 ||
    octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) ||
    (octets[0] === 169 && octets[1] === 254) ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168) ||
    (octets[0] === 198 && (octets[1] === 18 || octets[1] === 19)) ||
    octets[0] >= 224
  );
}

function isUnsafePushHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    isIP(host) !== 0
  );
}

export function isSafePushEndpoint(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      parsed.port === "" &&
      parsed.username === "" &&
      parsed.password === "" &&
      !isUnsafePushHost(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export async function assertPublicPushEndpoint(value: string): Promise<void> {
  if (!isSafePushEndpoint(value)) throw new Error("Unsafe push endpoint");
  const hostname = new URL(value).hostname.replace(/^\[|\]$/g, "");
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (addresses.length === 0 || addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new Error("Push endpoint resolves to a private address");
  }
}

export function normalizeOrigin(origin: string): string | undefined {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.origin;
  } catch {
    return undefined;
  }
}

export function isAllowedOrigin(
  origin: string | undefined,
  allowedOrigins: readonly string[]
): boolean {
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  return normalized !== undefined && origin === normalized && allowedOrigins.includes(normalized);
}

function requestPath(request: FastifyRequest): string {
  try {
    return new URL(request.url, "http://localhost").pathname;
  } catch {
    return request.url;
  }
}

function rateLimitKey(request: FastifyRequest): string {
  const path = requestPath(request);
  if (path === "/api/signals/export") return "export";
  if (path === "/api/candles" || path === "/api/klines") return "candles";
  if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
    return "mutation";
  }
  return "general";
}

export class ApiRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();

  constructor(private readonly options: RateLimitOptions) {}

  consume(request: FastifyRequest, now = Date.now()): RateLimitDecision {
    const category = rateLimitKey(request);
    const limit =
      category === "export"
        ? this.options.exportMax
        : category === "mutation"
          ? this.options.mutationMax
          : category === "candles"
            ? this.options.candleMax
            : this.options.generalMax;
    const key = `${category}:${request.ip}`;
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + this.options.windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      if (this.buckets.size > 10_000) this.prune(now);
      return { allowed: true, limit, remaining: limit - 1, resetAt };
    }

    existing.count += 1;
    return {
      allowed: existing.count <= limit,
      limit,
      remaining: Math.max(0, limit - existing.count),
      resetAt: existing.resetAt
    };
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) this.buckets.delete(key);
    }
  }
}

function isHttpsRequest(request: FastifyRequest, isProduction: boolean): boolean {
  const forwardedProto = request.headers["x-forwarded-proto"];
  const value = Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto;
  return (
    isProduction ||
    request.protocol === "https" ||
    value?.split(",")[0]?.trim().toLowerCase() === "https"
  );
}

export function registerSecurity(app: FastifyInstance, options: SecurityOptions): void {
  const limiter = new ApiRateLimiter(options.rateLimits);

  app.addHook("onRequest", async (request, reply) => {
    for (const [name, value] of Object.entries(securityHeaders)) {
      reply.header(name, value);
    }
    if (isHttpsRequest(request, options.isProduction)) {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    if (requestPath(request).startsWith("/api/")) {
      reply.header("Cache-Control", "no-store");
    }

    if (!isAllowedOrigin(request.headers.origin, options.allowedOrigins)) {
      return reply.code(403).send({ error: "Origin not allowed" });
    }
    if (request.method === "OPTIONS") return;
    const decision = limiter.consume(request);
    const resetSeconds = Math.max(1, Math.ceil((decision.resetAt - Date.now()) / 1_000));
    reply.header("RateLimit-Limit", String(decision.limit));
    reply.header("RateLimit-Remaining", String(decision.remaining));
    reply.header("RateLimit-Reset", String(resetSeconds));
    if (!decision.allowed) {
      reply.header("Retry-After", String(resetSeconds));
      return reply.code(429).send({ error: "Too many requests" });
    }
  });
}
