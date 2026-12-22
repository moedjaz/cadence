import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, gt } from "drizzle-orm";
import { sessions, settings as settingsTable, users, xAccounts } from "@cadence/db";
import { hashPassword, normalizeEmail, randomToken, verifyPassword } from "@cadence/core";
import { authOf, requireAuth, type AppContext, type AppEnv } from "../context";
import { createDemoAccount } from "../services/demo";
import { clientIp, readJson } from "../services/http";
import type { RateLimiter } from "../services/rate-limit";
import {
  clearSessionCookie,
  createSession,
  getSessionToken,
  publicUser,
  resolveAuth,
  serializeSettings,
  setSessionCookie,
} from "../services/auth";
import { publicXAccount } from "../services/serializers";
import { loginSchema, signupSchema, updateNameSchema, timezoneSchema } from "../validation";

const dummyHashPromise = hashPassword("cadence-timing-equalizer-1");

function rateLimited(c: AppContext, retryAfterSeconds: number) {
  c.header("Retry-After", String(retryAfterSeconds));
  return c.json(
    { error: "Too many attempts. Please wait a few minutes and try again.", code: "RATE_LIMITED" },
    429,
  );
}

export function authRoutes(limiter: RateLimiter) {
  const router = new Hono<AppEnv>();

  router.post("/signup", async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    const ip = clientIp(c);
    const limit = limiter.check(`signup:${ip}`, 10, 15 * 60_000);
    if (!limit.allowed) return rateLimited(c, limit.retryAfterSeconds);

    const parsed = await readJson(c, signupSchema);
    if (!parsed.success) return c.json({ error: parsed.error, code: "VALIDATION_ERROR" }, 400);
    const { name, email, password, timezone } = parsed.data;
    const normalizedEmail = normalizeEmail(email);

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (existing.length > 0) {
      return c.json({ error: "An account with this email already exists. Try signing in.", code: "EMAIL_TAKEN" }, 409);
    }

    const passwordHash = await hashPassword(password);
    const userId = randomUUID();
    let createdUser;
    let createdSettings;
    try {
      const insertedUser = await db
        .insert(users)
        .values({ id: userId, name, email: normalizedEmail, passwordHash, isDemo: false, createdAt: now, updatedAt: now })
        .returning();
      createdUser = insertedUser[0];
      const insertedSettings = await db
        .insert(settingsTable)
        .values({ userId, timezone: timezone || "UTC", createdAt: now, updatedAt: now })
        .returning();
      createdSettings = insertedSettings[0];
    } catch {
      return c.json({ error: "An account with this email already exists. Try signing in.", code: "EMAIL_TAKEN" }, 409);
    }

    const session = await createSession(db, userId, config.isProd, now);
    setSessionCookie(c, session.token, config.isProd);
    return c.json(
      {
        user: publicUser(createdUser),
        settings: serializeSettings(createdSettings),
        onboardingCompleted: false,
        xAccount: null,
      },
      201,
    );
  });

  router.post("/login", async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    const ip = clientIp(c);
    const ipLimit = limiter.check(`login-ip:${ip}`, 30, 15 * 60_000);
    if (!ipLimit.allowed) return rateLimited(c, ipLimit.retryAfterSeconds);

    const parsed = await readJson(c, loginSchema);
    if (!parsed.success) return c.json({ error: parsed.error, code: "VALIDATION_ERROR" }, 400);
    const normalizedEmail = normalizeEmail(parsed.data.email);
    const emailLimit = limiter.check(`login-email:${ip}:${normalizedEmail}`, 10, 15 * 60_000);
    if (!emailLimit.allowed) return rateLimited(c, emailLimit.retryAfterSeconds);

    const userRows = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    const user = userRows[0];
    const hash = user?.passwordHash ?? (await dummyHashPromise);
    const valid = await verifyPassword(parsed.data.password, hash);
    if (!user || !valid) {
      return c.json({ error: "Incorrect email or password.", code: "INVALID_CREDENTIALS" }, 401);
    }

    const session = await createSession(db, user.id, config.isProd, now);
    setSessionCookie(c, session.token, config.isProd);
    const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, user.id)).limit(1);
    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, user.id)).limit(1);
    let settings = settingsRows[0];
    if (!settings) {
      const inserted = await db
        .insert(settingsTable)
        .values({ userId: user.id, timezone: "UTC", createdAt: now, updatedAt: now })
        .returning();
      settings = inserted[0];
    }
    return c.json({
      user: publicUser(user),
      settings: serializeSettings(settings),
      onboardingCompleted: Boolean(settings.onboardingCompletedAt),
      xAccount: publicXAccount(accountRows[0]),
    });
  });

  router.post("/demo", async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    if (!config.demoEnabled) {
      return c.json({ error: "Demo mode is disabled on this server.", code: "DEMO_DISABLED" }, 404);
    }
    const ip = clientIp(c);
    const limit = limiter.check(`demo:${ip}`, 8, 10 * 60_000);
    if (!limit.allowed) return rateLimited(c, limit.retryAfterSeconds);

    let timezone = "UTC";
    try {
      const body = (await c.req.json()) as { timezone?: unknown };
      const parsedTz = timezoneSchema.safeParse(body?.timezone);
      if (parsedTz.success) timezone = parsedTz.data;
    } catch {
      // empty body is fine
    }

    const { user, settings } = await createDemoAccount(db, now, timezone);
    const session = await createSession(db, user.id, config.isProd, now);
    setSessionCookie(c, session.token, config.isProd);
    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, user.id)).limit(1);
    return c.json(
      {
        user: publicUser(user),
        settings: serializeSettings(settings),
        onboardingCompleted: true,
        xAccount: publicXAccount(accountRows[0]),
      },
      201,
    );
  });

  router.post("/logout", async (c) => {
    const { db, config } = { db: c.get("db"), config: c.get("config") };
    const token = getSessionToken(c);
    const auth = await resolveAuth(db, token, c.get("now"));
    if (auth) {
      await db.delete(sessions).where(and(eq(sessions.id, auth.sessionId), eq(sessions.userId, auth.user.id)));
    }
    clearSessionCookie(c, config.isProd);
    return c.json({ ok: true });
  });

  router.get("/me", async (c) => {
    const { db } = { db: c.get("db") };
    const auth = c.get("auth");
    if (!auth) return c.json({ error: "Not signed in.", code: "UNAUTHENTICATED" }, 401);
    const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, auth.user.id)).limit(1);
    const accountRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    let settings = settingsRows[0];
    if (!settings) {
      const inserted = await db
        .insert(settingsTable)
        .values({ userId: auth.user.id, timezone: "UTC", createdAt: c.get("now"), updatedAt: c.get("now") })
        .returning();
      settings = inserted[0];
    }
    return c.json({
      user: publicUser(auth.user),
      settings: serializeSettings(settings),
      onboardingCompleted: Boolean(settings.onboardingCompletedAt),
      xAccount: publicXAccount(accountRows[0]),
    });
  });

  router.patch("/me", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const parsed = await readJson(c, updateNameSchema);
    if (!parsed.success) return c.json({ error: parsed.error, code: "VALIDATION_ERROR" }, 400);
    const updated = await db
      .update(users)
      .set({ name: parsed.data.name, updatedAt: now })
      .where(eq(users.id, auth.user.id))
      .returning();
    return c.json({ user: publicUser(updated[0]) });
  });

  return router;
}
