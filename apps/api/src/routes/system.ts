import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { getWorkerStatus, publicConfig, runTick } from "@cadence/core";
import type { AppContext, AppEnv } from "../context";

function safeSecretEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function configRoutes() {
  const router = new Hono<AppEnv>();
  router.get("/config", (c) => c.json(publicConfig(c.get("config"))));
  router.get("/health", async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    try {
      await db.execute(sql`SELECT 1`);
      const worker = await getWorkerStatus(db, config.workerIntervalMs, now);
      return c.json({
        ok: true,
        db: config.databaseUrl ? "postgres" : "pglite",
        worker,
        aiProvider: config.ai.provider,
        xConfigured: config.x.configured,
        time: now.toISOString(),
      });
    } catch (error) {
      console.error("[cadence] Health check failed:", error);
      return c.json({ ok: false, error: "Database unavailable" }, 503);
    }
  });
  return router;
}

export function internalRoutes() {
  const router = new Hono<AppEnv>();

  const handleTick = async (c: AppContext) => {
    const { db, config, ai } = { db: c.get("db"), config: c.get("config"), ai: c.get("ai") };
    const authHeader = c.req.header("authorization") ?? "";
    const provided = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : c.req.header("x-cron-secret") ?? "";
    if (config.cronSecret) {
      if (!safeSecretEqual(provided, config.cronSecret)) {
        return c.json({ error: "Unauthorized.", code: "UNAUTHORIZED" }, 401);
      }
    } else if (config.isProd) {
      return c.json({ error: "CRON_SECRET isn't configured on this server.", code: "CRON_NOT_CONFIGURED" }, 401);
    }
    const summary = await runTick(db, { config, ai, now: c.get("now"), workerId: "cron" });
    return c.json({ ok: true, summary });
  };

  router.post("/tick", handleTick);
  router.get("/tick", handleTick);
  return router;
}
