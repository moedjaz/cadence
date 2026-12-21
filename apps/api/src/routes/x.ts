import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, lt } from "drizzle-orm";
import { settings as settingsTable, tweets, xAccounts, xOauthStates } from "@cadence/db";
import {
  X_SCOPE_STRING,
  XApiError,
  buildXAuthorizeUrl,
  createPkcePair,
  encryptSecret,
  exchangeXCode,
  fetchXMe,
  getOrCreateSettings,
  logActivity,
  randomToken,
  sha256Hex,
} from "@cadence/core";
import { authOf, requireAuth, type AppContext, type AppEnv } from "../context";
import { getSessionToken, resolveAuth } from "../services/auth";
import { publicXAccount } from "../services/serializers";

function webUrl(c: AppContext, path: string, params: Record<string, string> = {}): string {
  const url = new URL(path, c.get("config").webOrigin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function safeRedirect(c: AppContext, path: string, params: Record<string, string> = {}): Response {
  return c.redirect(webUrl(c, path, params), 302);
}

function callbackTarget(settings: { onboardingCompletedAt: Date | null } | undefined, params: Record<string, string>): string {
  if (!settings?.onboardingCompletedAt) {
    return "/onboarding";
  }
  return "/app/settings";
}

function callbackParams(settings: { onboardingCompletedAt: Date | null } | undefined, key: string, value: string): Record<string, string> {
  const params: Record<string, string> = { x: key };
  if (!settings?.onboardingCompletedAt) params.step = "4";
  if (key === "error") params.message = value;
  else if (value) params.detail = value;
  return params;
}

export function xRoutes() {
  const router = new Hono<AppEnv>();

  router.get("/connect", requireAuth, async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    const auth = authOf(c);
    if (!config.x.configured) {
      return c.json(
        {
          error: "X isn't configured on this server yet. Add X_CLIENT_ID and X_CLIENT_SECRET to enable it.",
          code: "X_NOT_CONFIGURED",
        },
        503,
      );
    }
    const { verifier, challenge } = createPkcePair();
    void challenge;
    const state = randomToken(32);
    const stateHash = sha256Hex(state);
    await db.delete(xOauthStates).where(eq(xOauthStates.userId, auth.user.id));
    await db.insert(xOauthStates).values({
      id: randomUUID(),
      userId: auth.user.id,
      stateHash,
      codeVerifier: verifier,
      redirectUri: config.x.redirectUri,
      expiresAt: new Date(now.getTime() + 10 * 60_000),
      createdAt: now,
    });
    const url = buildXAuthorizeUrl({
      clientId: config.x.clientId,
      redirectUri: config.x.redirectUri,
      state,
      codeVerifier: verifier,
    });
    return c.json({ url });
  });

  router.get("/callback", async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    const auth = await resolveAuth(db, getSessionToken(c), now);
    if (!auth) {
      return safeRedirect(c, "/login", { x: "error", message: "Sign in first, then connect your X account." });
    }
    const currentSettingsRows = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.userId, auth.user.id))
      .limit(1);
    const currentSettings = currentSettingsRows[0];

    const oauthError = c.req.query("error");
    if (oauthError) {
      return safeRedirect(
        c,
        callbackTarget(currentSettings, {}),
        callbackParams(
          currentSettings,
          "error",
          oauthError === "access_denied" ? "You cancelled the X authorization." : "X didn't complete the authorization. Please try again.",
        ),
      );
    }

    const state = c.req.query("state");
    const code = c.req.query("code");
    if (!state || !code) {
      return safeRedirect(
        c,
        callbackTarget(currentSettings, {}),
        callbackParams(currentSettings, "error", "X sent an incomplete response. Please try connecting again."),
      );
    }

    const stateHash = sha256Hex(state);
    const stateRows = await db
      .select()
      .from(xOauthStates)
      .where(eq(xOauthStates.stateHash, stateHash))
      .limit(1);
    const stateRow = stateRows[0];
    if (stateRow) {
      await db.delete(xOauthStates).where(eq(xOauthStates.id, stateRow.id));
    }
    if (
      !stateRow ||
      stateRow.userId !== auth.user.id ||
      stateRow.expiresAt.getTime() <= now.getTime()
    ) {
      return safeRedirect(
        c,
        callbackTarget(currentSettings, {}),
        callbackParams(currentSettings, "error", "This X connection request expired or was already used. Please try again."),
      );
    }

    if (!config.x.clientId) {
      return safeRedirect(
        c,
        callbackTarget(currentSettings, {}),
        callbackParams(currentSettings, "error", "X isn't configured on this server yet."),
      );
    }

    try {
      const token = await exchangeXCode({
        clientId: config.x.clientId,
        clientSecret: config.x.clientSecret || undefined,
        redirectUri: stateRow.redirectUri,
        code,
        codeVerifier: stateRow.codeVerifier,
        apiBaseUrl: config.x.apiBaseUrl,
      });
      const me = await fetchXMe(token.accessToken, { apiBaseUrl: config.x.apiBaseUrl });
      const expiresAt = token.expiresIn ? new Date(now.getTime() + token.expiresIn * 1000) : null;
      const existingRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
      const existing = existingRows[0];
      const values = {
        xUserId: me.id,
        username: me.username,
        name: me.name,
        profileImageUrl: me.profileImageUrl ?? null,
        accessTokenEnc: encryptSecret(token.accessToken, config.tokenKey),
        refreshTokenEnc: token.refreshToken ? encryptSecret(token.refreshToken, config.tokenKey) : null,
        tokenExpiresAt: expiresAt,
        scopes: token.scope || X_SCOPE_STRING,
        isSimulated: false,
        needsReconnect: false,
        connectedAt: now,
        updatedAt: now,
      };
      if (existing) {
        await db.update(xAccounts).set(values).where(eq(xAccounts.id, existing.id));
      } else {
        await db.insert(xAccounts).values({ id: randomUUID(), userId: auth.user.id, ...values });
      }
      await logActivity(
        db,
        auth.user.id,
        "x_connected",
        `X account connected (@${me.username}).`,
        { username: me.username, xUserId: me.id, simulated: false },
        now,
      );
      const freshSettings = await getOrCreateSettings(db, auth.user.id);
      return safeRedirect(
        c,
        callbackTarget(freshSettings, {}),
        callbackParams(freshSettings, "connected", me.username),
      );
    } catch (error) {
      const message =
        error instanceof XApiError
          ? error.message
          : "Couldn't connect your X account. Please try again.";
      if (error instanceof XApiError) {
        console.warn(`[cadence] X OAuth callback failed (${error.code}): ${error.detail ?? error.message}`);
      } else {
        console.error("[cadence] Unexpected X callback error:", error);
      }
      return safeRedirect(c, callbackTarget(currentSettings, {}), callbackParams(currentSettings, "error", message));
    }
  });

  router.post("/simulate", requireAuth, async (c) => {
    const { db, config, now } = { db: c.get("db"), config: c.get("config"), now: c.get("now") };
    const auth = authOf(c);
    if (!(config.demoEnabled && (!config.x.configured || auth.user.isDemo))) {
      return c.json(
        { error: "A simulated X account is only available in demo mode.", code: "SIMULATION_DISABLED" },
        403,
      );
    }
    const existingRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    const existing = existingRows[0];
    if (existing && !existing.isSimulated) {
      return c.json({ error: "A real X account is already connected. Disconnect it first.", code: "X_ALREADY_CONNECTED" }, 409);
    }
    if (existing) {
      const updated = await db
        .update(xAccounts)
        .set({ needsReconnect: false, updatedAt: now })
        .where(eq(xAccounts.id, existing.id))
        .returning();
      return c.json({ xAccount: publicXAccount(updated[0]) });
    }
    const base = auth.user.name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 10) || "cadence";
    const suffix = randomToken(4).replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 4) || "demo";
    const username = `${base}_${suffix}`.slice(0, 15);
    const inserted = await db
      .insert(xAccounts)
      .values({
        id: randomUUID(),
        userId: auth.user.id,
        xUserId: `sim_${auth.user.id.slice(0, 8)}`,
        username,
        name: auth.user.name,
        profileImageUrl: null,
        accessTokenEnc: null,
        refreshTokenEnc: null,
        tokenExpiresAt: null,
        scopes: X_SCOPE_STRING,
        isSimulated: true,
        needsReconnect: false,
        connectedAt: now,
        updatedAt: now,
      })
      .returning();
    await logActivity(
      db,
      auth.user.id,
      "x_connected",
      `Simulated X account connected (@${username}).`,
      { username, simulated: true },
      now,
    );
    return c.json({ xAccount: publicXAccount(inserted[0]) }, 201);
  });

  router.post("/disconnect", requireAuth, async (c) => {
    const { db, now } = { db: c.get("db"), now: c.get("now") };
    const auth = authOf(c);
    const existingRows = await db.select().from(xAccounts).where(eq(xAccounts.userId, auth.user.id)).limit(1);
    const existing = existingRows[0];
    if (!existing) return c.json({ ok: true });

    await db.delete(xAccounts).where(eq(xAccounts.id, existing.id));
    const cancelled = await db
      .update(tweets)
      .set({
        status: "cancelled",
        queueReason: null,
        scheduledFor: null,
        errorCode: "x_disconnected",
        errorMessage: "Cancelled because X was disconnected.",
        updatedAt: now,
      })
      .where(and(eq(tweets.userId, auth.user.id), eq(tweets.status, "queued")))
      .returning({ id: tweets.id });
    void cancelled;

    const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, auth.user.id)).limit(1);
    if (settingsRows[0]?.automationStatus === "active") {
      await db
        .update(settingsTable)
        .set({ automationStatus: "paused", updatedAt: now })
        .where(eq(settingsTable.userId, auth.user.id));
      await logActivity(
        db,
        auth.user.id,
        "automation_paused",
        "Automation paused because your X account was disconnected.",
        { reason: "x_disconnected" },
        now,
      );
    }
    await logActivity(
      db,
      auth.user.id,
      "x_disconnected",
      existing.isSimulated
        ? "Simulated X account disconnected."
        : "X account disconnected.",
      { simulated: existing.isSimulated, username: existing.username },
      now,
    );
    return c.json({ ok: true, cancelledQueued: cancelled.length });
  });

  return router;
}
