import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Db } from "@cadence/db";
import type { AiService, AppConfig } from "@cadence/core";
import { getSessionToken, resolveAuth } from "./services/auth";
import { clientIp } from "./services/http";
import { RateLimiter } from "./services/rate-limit";
import type { AppEnv } from "./context";
import { aiRoutes } from "./routes/ai";
import { authRoutes } from "./routes/auth";
import { dashboardRoutes } from "./routes/dashboard";
import { onboardingRoutes, settingsRoutes } from "./routes/settings";
import { configRoutes, internalRoutes } from "./routes/system";
import { tweetRoutes } from "./routes/tweets";
import { xRoutes } from "./routes/x";

export interface AppDeps {
  db: Db;
  config: AppConfig;
  ai: AiService;
  clock?: () => Date;
  staticDir?: string;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function createApp(deps: AppDeps) {
  const app = new Hono<AppEnv>();
  const limiter = new RateLimiter();
  const { db, config, ai } = deps;
  const privateRateLimit = new RateLimiter();
  const staticDir = deps.staticDir && existsSync(deps.staticDir) ? deps.staticDir : undefined;

  const allowedOrigins = new Set(
    [config.webOrigin, config.appUrl, config.apiPublicUrl].filter(Boolean).map((value) => value.replace(/\/+$/, "")),
  );

  app.use("*", async (c, next) => {
    c.set("db", db);
    c.set("config", config);
    c.set("ai", ai);
    c.set("requestId", randomUUID());
    c.set("now", deps.clock ? deps.clock() : new Date());
    c.set("auth", null);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    if (staticDir) {
      c.header(
        "Content-Security-Policy",
        "default-src 'self'; img-src 'self' data: https://pbs.twimg.com https://abs.twimg.com; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      );
    }
    await next();
  });

  app.use("/api/*", async (c, next) => {
    const origin = c.req.header("origin");
    const method = c.req.method.toUpperCase();
    if (origin) {
      const normalized = origin.replace(/\/+$/, "");
      let sameOrigin = false;
      try {
        const originHost = new URL(origin).host;
        const requestHost = (c.req.header("x-forwarded-host") ?? c.req.header("host") ?? "").split(",")[0]?.trim();
        sameOrigin = Boolean(originHost && requestHost && originHost === requestHost);
      } catch {
        sameOrigin = false;
      }
      if (allowedOrigins.has(normalized) || sameOrigin) {
        c.header("Access-Control-Allow-Origin", origin);
        c.header("Vary", "Origin");
        c.header("Access-Control-Allow-Credentials", "true");
        c.header("Access-Control-Allow-Headers", "Content-Type");
        c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      } else if (MUTATING.has(method)) {
        return c.json({ error: "This request came from an untrusted origin.", code: "CSRF_BLOCKED" }, 403);
      }
    }
    if (method === "OPTIONS") return c.body(null, 204);
    await next();
  });

  app.use("/api/*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "Request body is too large.", code: "PAYLOAD_TOO_LARGE" }, 413) }));

  app.use("/api/*", async (c, next) => {
    if (!c.req.path.startsWith("/api/health")) {
      const ip = clientIp(c);
      const limit = privateRateLimit.check(`api:${ip}`, 600, 60_000);
      if (!limit.allowed) {
        c.header("Retry-After", String(limit.retryAfterSeconds));
        return c.json({ error: "Too many requests. Slow down for a moment.", code: "RATE_LIMITED" }, 429);
      }
    }
    await next();
  });

  app.use("/api/*", async (c, next) => {
    const auth = await resolveAuth(db, getSessionToken(c), c.get("now"));
    c.set("auth", auth);
    await next();
  });

  app.route("/api", configRoutes());
  app.route("/api/auth", authRoutes(limiter));
  app.route("/api/settings", settingsRoutes());
  app.route("/api/ai", aiRoutes(limiter));
  app.route("/api/onboarding", onboardingRoutes());
  app.route("/api/tweets", tweetRoutes(limiter));
  app.route("/api/x", xRoutes());
  app.route("/api/dashboard", dashboardRoutes());
  app.route("/api/internal", internalRoutes());

  app.all("/api/*", (c) => c.json({ error: "Not found.", code: "NOT_FOUND" }, 404));

  if (staticDir) {
    const relativeRoot = resolve(staticDir);
    app.use("*", serveStatic({ root: relativeRoot }));
    app.get("*", serveStatic({ path: resolve(relativeRoot, "index.html") }));
  }

  app.notFound((c) => {
    if (c.req.path.startsWith("/api/")) return c.json({ error: "Not found.", code: "NOT_FOUND" }, 404);
    return c.text("Not found", 404);
  });

  app.onError((error, c) => {
    console.error(`[cadence] Unhandled error ${c.get("requestId") ?? ""}:`, error);
    return c.json({ error: "Something went wrong on our side. Please try again.", code: "INTERNAL_ERROR" }, 500);
  });

  return app;
}
