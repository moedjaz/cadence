import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { aiCredentials } from "@cadence/db";
import {
  USER_AI_PROVIDERS,
  defaultModelFor,
  encryptUserApiKey,
  getOrCreateSettings,
  logActivity,
  verifyAiKey,
} from "@cadence/core";
import { authOf, requireAuth, type AppContext, type AppEnv } from "../context";
import { readJson } from "../services/http";
import { buildAiStatus } from "../services/ai-status";
import type { RateLimiter } from "../services/rate-limit";
import { aiKeySchema } from "../validation";

export function aiRoutes(limiter: RateLimiter) {
  const router = new Hono<AppEnv>();

  async function status(c: AppContext) {
    const auth = authOf(c);
    const settings = await getOrCreateSettings(c.get("db"), auth.user.id);
    return buildAiStatus(c.get("db"), auth.user.id, c.get("config"), settings);
  }

  router.get("/", requireAuth, async (c) => {
    return c.json({ ai: await status(c) });
  });

  router.put("/key", requireAuth, async (c) => {
    const auth = authOf(c);
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    const limit = limiter.check(`ai-key:${auth.user.id}`, 10, 10 * 60_000);
    if (!limit.allowed) {
      c.header("Retry-After", String(limit.retryAfterSeconds));
      return c.json({ error: "Too many key attempts. Wait a few minutes and try again.", code: "RATE_LIMITED" }, 429);
    }

    const parsed = await readJson(c, aiKeySchema);
    if (!parsed.success) return c.json({ error: parsed.error, code: "VALIDATION_ERROR" }, 400);
    const provider = parsed.data.provider;
    if (!USER_AI_PROVIDERS.includes(provider)) {
      return c.json({ error: "Pick a supported provider.", code: "VALIDATION_ERROR" }, 400);
    }
    const model = parsed.data.model?.trim() || defaultModelFor(provider);
    const apiKey = parsed.data.apiKey.trim();

    const check = await verifyAiKey({ provider, apiKey, model, baseUrl: config.aiUserBaseUrl });
    if (!check.ok) {
      return c.json({ error: check.message ?? "That key didn't work.", code: "AI_KEY_INVALID" }, 400);
    }

    const apiKeyEnc = encryptUserApiKey(apiKey, config.tokenKey);
    await db
      .insert(aiCredentials)
      .values({ userId: auth.user.id, provider, model, apiKeyEnc, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: aiCredentials.userId,
        set: { provider, model, apiKeyEnc, updatedAt: now },
      });
    await logActivity(
      db,
      auth.user.id,
      "ai_key_connected",
      `Your own AI key is connected. Cadence now generates with your ${provider} account.`,
      { provider, model },
      now,
    );

    return c.json({ ok: true, ai: await status(c) });
  });

  router.delete("/key", requireAuth, async (c) => {
    const auth = authOf(c);
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const removed = await db
      .delete(aiCredentials)
      .where(eq(aiCredentials.userId, auth.user.id))
      .returning({ userId: aiCredentials.userId });
    if (removed.length > 0) {
      await logActivity(
        db,
        auth.user.id,
        "ai_key_removed",
        "Your AI key was removed. Generation returns to the shared free allowance.",
        {},
        now,
      );
    }
    return c.json({ ok: true, ai: await status(c) });
  });

  return router;
}
