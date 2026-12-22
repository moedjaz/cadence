import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { and, desc, eq } from "drizzle-orm";
import {
  activityLog,
  openDb,
  settings as settingsTable,
  tweets,
  users,
  xAccounts,
  type Db,
  type DbHandle,
} from "@cadence/db";
import {
  GenerationError,
  createAiService,
  decryptSecret,
  encryptSecret,
  generateTweetForUser,
  getWorkerStatus,
  hashTweetContent,
  runTick,
  type AiService,
  type AppConfig,
  type GeneratedPost,
} from "../src/index";

const KEY = "c".repeat(64);
const NOW = new Date("2026-12-21T10:00:00.000Z");

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const x = {
    clientId: "",
    clientSecret: "",
    redirectUri: "http://localhost:8787/api/x/callback",
    apiBaseUrl: "https://api.x.com",
    configured: false,
    ...(overrides.x ?? {}),
  };
  return {
    nodeEnv: "test",
    isProd: false,
    appUrl: "http://localhost:5173",
    webOrigin: "http://localhost:5173",
    apiPublicUrl: "http://localhost:8787",
    port: 8787,
    databaseUrl: undefined,
    pglitePath: "memory://",
    tokenKey: KEY,
    ai: { provider: "demo", apiKey: "", model: "demo", baseUrl: "", isDemo: true },
    aiUserBaseUrl: "",
    x,
    demoEnabled: true,
    embedWorker: false,
    workerIntervalMs: 10_000,
    cronSecret: "",
    ...overrides,
    // keep the merged x object intact
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

const handles: DbHandle[] = [];

async function makeDb(): Promise<{ handle: DbHandle; db: Db }> {
  const handle = await openDb({ pglitePath: "memory://" });
  handles.push(handle);
  return { handle, db: handle.db };
}

afterEach(async () => {
  while (handles.length) {
    const handle = handles.pop();
    await handle?.close().catch(() => undefined);
  }
});

async function seedUser(
  db: Db,
  overrides: Partial<typeof settingsTable.$inferInsert> = {},
): Promise<{ userId: string; settings: typeof settingsTable.$inferSelect }> {
  const userId = randomUUID();
  await db.insert(users).values({
    id: userId,
    name: "Test User",
    email: `${userId}@example.com`,
    passwordHash: "x",
    createdAt: new Date(NOW.getTime() - 86400_000),
    updatedAt: new Date(NOW.getTime() - 86400_000),
  });
  const inserted = await db
    .insert(settingsTable)
    .values({
      userId,
      niche: "ai",
      audience: "founders",
      keywords: ["AI agents"],
      onboardingCompletedAt: new Date(NOW.getTime() - 86400_000),
      nextRunAt: new Date(NOW.getTime() - 60_000),
      createdAt: new Date(NOW.getTime() - 86400_000),
      updatedAt: new Date(NOW.getTime() - 86400_000),
      ...overrides,
    })
    .returning();
  return { userId, settings: inserted[0] };
}

async function seedAccount(
  db: Db,
  userId: string,
  overrides: Partial<typeof xAccounts.$inferInsert> = {},
): Promise<typeof xAccounts.$inferSelect> {
  const inserted = await db
    .insert(xAccounts)
    .values({
      id: randomUUID(),
      userId,
      xUserId: "sim_1",
      username: "tester",
      name: "Test User",
      isSimulated: true,
      needsReconnect: false,
      scopes: "tweet.read tweet.write users.read offline.access",
      connectedAt: NOW,
      updatedAt: NOW,
      ...overrides,
    })
    .returning();
  return inserted[0];
}

async function seedTweet(
  db: Db,
  userId: string,
  content: string,
  overrides: Partial<typeof tweets.$inferInsert> = {},
): Promise<typeof tweets.$inferSelect> {
  const id = randomUUID();
  const inserted = await db
    .insert(tweets)
    .values({
      id,
      userId,
      content,
      status: "queued",
      queueReason: "manual_approve",
      scheduledFor: NOW,
      contentHash: hashTweetContent(content),
      source: "ai",
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    })
    .returning();
  return inserted[0];
}

const demoAi = (): AiService => createAiService({ provider: "demo", apiKey: "", model: "demo", baseUrl: "", isDemo: true });

function stubAi(responses: GeneratedPost[][]): AiService & { generate: ReturnType<typeof vi.fn> } {
  let call = 0;
  const generate = vi.fn(async () => {
    const response = responses[Math.min(call, responses.length - 1)];
    call += 1;
    return response;
  });
  return { provider: "openai", isDemo: false, model: "stub", generate } as unknown as AiService & { generate: ReturnType<typeof vi.fn> };
}

describe("scheduler and publisher", () => {
  it("generates a pending draft for a due manual-mode schedule and advances the next run", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "manual", automationStatus: "active" });
    const config = testConfig();
    const ai = demoAi();
    const summary = await runTick(db, { config, ai, now: NOW });

    expect(summary.generated).toBe(1);
    expect(summary.published).toBe(0);
    const rows = await db.select().from(tweets).where(eq(tweets.userId, userId));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("pending");
    expect(rows[0].queueReason).toBeNull();
    expect(rows[0].source).toBe("ai");
    const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId));
    expect(settingsRows[0].nextRunAt?.toISOString()).toBe(new Date(NOW.getTime() + 210 * 60_000).toISOString());
    expect(settingsRows[0].lastRunAt?.toISOString()).toBe(NOW.toISOString());

    const again = await runTick(db, { config, ai, now: NOW });
    expect(again.generated).toBe(0);
    expect(await db.select().from(tweets).where(eq(tweets.userId, userId))).toHaveLength(1);
  });

  it("writes, queues, and publishes in one tick in autopilot mode (simulated X)", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "auto", automationStatus: "active" });
    await seedAccount(db, userId);
    const summary = await runTick(db, { config: testConfig(), ai: demoAi(), now: NOW });

    expect(summary.generated).toBe(1);
    expect(summary.published).toBe(1);
    expect(summary.simulatedPublished).toBe(1);
    const rows = await db.select().from(tweets).where(eq(tweets.userId, userId));
    expect(rows[0].status).toBe("published");
    expect(rows[0].xTweetId).toMatch(/^sim_/);
    expect(rows[0].xUrl).toBeNull();
    expect(rows[0].queueReason).toBe("auto_schedule");
    expect(rows[0].publishedAt?.toISOString()).toBe(NOW.toISOString());
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, userId));
    expect(logs.some((log) => log.type === "tweet_published")).toBe(true);
  });

  it("refreshes an expiring token and publishes through the real X API path", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "auto", automationStatus: "active", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    const account = await seedAccount(db, userId, {
      isSimulated: false,
      xUserId: "42",
      username: "ada",
      accessTokenEnc: encryptSecret("expired-access", KEY),
      refreshTokenEnc: encryptSecret("refresh-1", KEY),
      tokenExpiresAt: new Date(NOW.getTime() - 60_000),
    });
    const tweet = await seedTweet(db, userId, "A real post that should be published with a refreshed token.");
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/2/oauth2/token")) {
        expect(init?.method).toBe("POST");
        const body = new URLSearchParams(String(init?.body));
        expect(body.get("grant_type")).toBe("refresh_token");
        expect(body.get("refresh_token")).toBe("refresh-1");
        return jsonResponse({ access_token: "access-2", refresh_token: "refresh-2", expires_in: 7200, token_type: "bearer" });
      }
      if (url.endsWith("/2/tweets")) {
        expect(init?.method).toBe("POST");
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer access-2");
        expect(JSON.parse(String(init?.body))).toEqual({ text: tweet.content });
        return jsonResponse({ data: { id: "777", text: tweet.content } }, 201);
      }
      throw new Error(`Unexpected URL ${url}`);
    });
    const config = testConfig({ x: { clientId: "cid", clientSecret: "sec", redirectUri: "http://localhost:8787/api/x/callback", apiBaseUrl: "https://api.x.com", configured: true } });
    const summary = await runTick(db, { config, ai: demoAi(), now: NOW, fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(summary.published).toBe(1);
    const updated = (await db.select().from(tweets).where(eq(tweets.id, tweet.id)))[0];
    expect(updated.status).toBe("published");
    expect(updated.xTweetId).toBe("777");
    expect(updated.xUrl).toBe("https://x.com/ada/status/777");
    const updatedAccount = (await db.select().from(xAccounts).where(eq(xAccounts.id, account.id)))[0];
    expect(decryptSecret(updatedAccount.accessTokenEnc!, KEY)).toBe("access-2");
    expect(decryptSecret(updatedAccount.refreshTokenEnc!, KEY)).toBe("refresh-2");
    expect(updatedAccount.tokenExpiresAt?.toISOString()).toBe(new Date(NOW.getTime() + 7200_000).toISOString());
    expect(updatedAccount.accessTokenEnc).not.toContain("access-2");
  });

  it("holds autopilot posts while paused but still publishes manually approved posts", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "auto", automationStatus: "paused" });
    await seedAccount(db, userId);
    const held = await seedTweet(db, userId, "Autopilot post that should be held while paused.", { queueReason: "auto_schedule" });
    const approved = await seedTweet(db, userId, "Manually approved post that should go out even while paused.", { queueReason: "manual_approve" });
    const summary = await runTick(db, { config: testConfig(), ai: demoAi(), now: NOW });
    expect(summary.published).toBe(1);
    expect(summary.skipped).toBe(1);
    const heldRow = (await db.select().from(tweets).where(eq(tweets.id, held.id)))[0];
    const approvedRow = (await db.select().from(tweets).where(eq(tweets.id, approved.id)))[0];
    expect(heldRow.status).toBe("queued");
    expect(approvedRow.status).toBe("published");
  });

  it("requeues rate-limited posts with backoff and fails after the final attempt", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "manual", automationStatus: "paused", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    await seedAccount(db, userId, {
      isSimulated: false,
      accessTokenEnc: encryptSecret("token", KEY),
      tokenExpiresAt: new Date(NOW.getTime() + 3600_000),
    });
    const tweet = await seedTweet(db, userId, "Rate limited post that should be retried with backoff.");
    const limitedFetch = vi.fn(async () => jsonResponse({ detail: "Too Many Requests" }, 429, { "retry-after": "60" }));
    const config = testConfig({ x: { clientId: "cid", clientSecret: "", redirectUri: "http://localhost/x", apiBaseUrl: "https://api.x.com", configured: true } });

    const first = await runTick(db, { config, ai: demoAi(), now: NOW, fetchImpl: limitedFetch as unknown as typeof fetch });
    expect(first.retried).toBe(1);
    let row = (await db.select().from(tweets).where(eq(tweets.id, tweet.id)))[0];
    expect(row.status).toBe("queued");
    expect(row.attemptCount).toBe(1);
    expect(row.errorCode).toBe("x_rate_limited");
    expect(row.scheduledFor?.toISOString()).toBe(new Date(NOW.getTime() + 60_000).toISOString());

    // Not due yet, so the next tick should not call X again.
    const early = await runTick(db, { config, ai: demoAi(), now: new Date(NOW.getTime() + 30_000), fetchImpl: limitedFetch as unknown as typeof fetch });
    expect(early.retried + early.failed + early.published).toBe(0);
    expect(limitedFetch).toHaveBeenCalledTimes(1);

    await db.update(tweets).set({ scheduledFor: NOW, attemptCount: 2 }).where(eq(tweets.id, tweet.id));
    const final = await runTick(db, { config, ai: demoAi(), now: NOW, fetchImpl: limitedFetch as unknown as typeof fetch });
    expect(final.failed).toBe(1);
    row = (await db.select().from(tweets).where(eq(tweets.id, tweet.id)))[0];
    expect(row.status).toBe("failed");
    expect(row.errorCode).toBe("x_rate_limited");
  });

  it("marks 5xx publish responses as uncertain and never auto-retries them", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "manual", automationStatus: "paused", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    await seedAccount(db, userId, {
      isSimulated: false,
      accessTokenEnc: encryptSecret("token", KEY),
      tokenExpiresAt: new Date(NOW.getTime() + 3600_000),
    });
    const tweet = await seedTweet(db, userId, "A post that hits a 503 and must not be retried blindly.");
    const failingFetch = vi.fn(async () => jsonResponse({ title: "Service Unavailable" }, 503));
    const config = testConfig({ x: { clientId: "cid", clientSecret: "", redirectUri: "http://localhost/x", apiBaseUrl: "https://api.x.com", configured: true } });

    const first = await runTick(db, { config, ai: demoAi(), now: NOW, fetchImpl: failingFetch as unknown as typeof fetch });
    expect(first.failed).toBe(1);
    const row = (await db.select().from(tweets).where(eq(tweets.id, tweet.id)))[0];
    expect(row.status).toBe("failed");
    expect(row.errorCode).toBe("publish_uncertain");
    expect(row.errorMessage).toMatch(/didn't confirm/i);

    const second = await runTick(db, { config, ai: demoAi(), now: new Date(NOW.getTime() + 5000), fetchImpl: failingFetch as unknown as typeof fetch });
    expect(second.failed + second.retried + second.published).toBe(0);
    expect(failingFetch).toHaveBeenCalledTimes(1);
  });

  it("flags the account for reconnect and pauses autopilot on a 401", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "auto", automationStatus: "active", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    const account = await seedAccount(db, userId, {
      isSimulated: false,
      accessTokenEnc: encryptSecret("token", KEY),
      tokenExpiresAt: new Date(NOW.getTime() + 3600_000),
    });
    const tweet = await seedTweet(db, userId, "A post that will be rejected because authorization is gone.", { queueReason: "auto_schedule" });
    const unauthorizedFetch = vi.fn(async () => jsonResponse({ title: "Unauthorized" }, 401));
    const config = testConfig({ x: { clientId: "cid", clientSecret: "", redirectUri: "http://localhost/x", apiBaseUrl: "https://api.x.com", configured: true } });

    const summary = await runTick(db, { config, ai: demoAi(), now: NOW, fetchImpl: unauthorizedFetch as unknown as typeof fetch });
    expect(summary.failed).toBe(1);
    const row = (await db.select().from(tweets).where(eq(tweets.id, tweet.id)))[0];
    expect(row.status).toBe("failed");
    expect(row.errorCode).toBe("x_reconnect_required");
    const updatedAccount = (await db.select().from(xAccounts).where(eq(xAccounts.id, account.id)))[0];
    expect(updatedAccount.needsReconnect).toBe(true);
    const updatedSettings = (await db.select().from(settingsTable).where(eq(settingsTable.userId, userId)))[0];
    expect(updatedSettings.automationStatus).toBe("paused");
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, userId));
    expect(logs.some((log) => log.type === "automation_paused")).toBe(true);
  });

  it("surfaces an exhausted X credit balance and pauses autopilot", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "auto", automationStatus: "active", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    await seedAccount(db, userId, {
      isSimulated: false,
      accessTokenEnc: encryptSecret("token", KEY),
      tokenExpiresAt: new Date(NOW.getTime() + 3600_000),
    });
    const tweet = await seedTweet(db, userId, "A post that fails because the developer credits ran out.", { queueReason: "auto_schedule" });
    const cappedFetch = vi.fn(async () => jsonResponse({ title: "Forbidden", detail: "Usage cap reached for this app" }, 403));
    const config = testConfig({ x: { clientId: "cid", clientSecret: "", redirectUri: "http://localhost/x", apiBaseUrl: "https://api.x.com", configured: true } });

    const summary = await runTick(db, { config, ai: demoAi(), now: NOW, fetchImpl: cappedFetch as unknown as typeof fetch });
    expect(summary.failed).toBe(1);
    const row = (await db.select().from(tweets).where(eq(tweets.id, tweet.id)))[0];
    expect(row.status).toBe("failed");
    expect(row.errorCode).toBe("x_credits_exhausted");
    expect(row.errorMessage).toMatch(/credits for this app are used up/i);
    const updatedSettings = (await db.select().from(settingsTable).where(eq(settingsTable.userId, userId)))[0];
    expect(updatedSettings.automationStatus).toBe("paused");
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, userId));
    expect(logs.some((log) => log.type === "automation_paused" && (log.meta as { reason?: string }).reason === "x_credits_exhausted")).toBe(true);
  });

  it("recovers stale publishing rows as uncertain failures instead of republishing", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { automationStatus: "paused", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    await seedAccount(db, userId);
    const stale = await seedTweet(db, userId, "A post left in publishing by a crashed worker.", {
      status: "publishing",
      updatedAt: new Date(NOW.getTime() - 10 * 60_000),
      attemptCount: 1,
    });
    await runTick(db, { config: testConfig(), ai: demoAi(), now: NOW });
    const row = (await db.select().from(tweets).where(eq(tweets.id, stale.id)))[0];
    expect(row.status).toBe("failed");
    expect(row.errorCode).toBe("publish_uncertain");
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, userId));
    expect(logs.some((log) => log.type === "tweet_failed" && (log.meta as { recovered?: boolean }).recovered)).toBe(true);
  });

  it("auto-pauses autopilot when the schedule is due without a connected X account", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "auto", automationStatus: "active" });
    const summary = await runTick(db, { config: testConfig(), ai: demoAi(), now: NOW });
    expect(summary.generated).toBe(0);
    expect(summary.skipped).toBe(1);
    const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId));
    expect(settingsRows[0].automationStatus).toBe("paused");
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, userId));
    expect(logs.some((log) => log.type === "automation_paused")).toBe(true);
  });

  it("skips generation in manual mode when the approval queue is full", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "manual", automationStatus: "active" });
    for (let i = 0; i < 8; i += 1) {
      await seedTweet(db, userId, `Existing pending draft number ${i + 1} with enough unique words to avoid similarity checks.`, { status: "pending", queueReason: null, scheduledFor: null });
    }
    const ai = stubAi([[{ text: "This draft should never be generated because the queue is already full.", topic: "t", angle: "a" }]]);
    const summary = await runTick(db, { config: testConfig(), ai, now: NOW });
    expect(summary.generated).toBe(0);
    expect(summary.skipped).toBe(1);
    expect(ai.generate).not.toHaveBeenCalled();
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, userId));
    expect(logs.some((log) => log.type === "queue_full")).toBe(true);
  });

  it("records a worker heartbeat that goes stale after the threshold", async () => {
    const { db } = await makeDb();
    await seedUser(db, { automationStatus: "paused", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    await runTick(db, { config: testConfig(), ai: demoAi(), now: NOW, workerId: "test-worker" });
    const fresh = await getWorkerStatus(db, 10_000, new Date(NOW.getTime() + 20_000));
    expect(fresh.online).toBe(true);
    expect(fresh.workerId).toBe("test-worker");
    const stale = await getWorkerStatus(db, 10_000, new Date(NOW.getTime() + 60_000));
    expect(stale.online).toBe(false);
  });
});

describe("generation and duplicate guard", () => {
  it("skips candidates that duplicate recent posts and picks a fresh one", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { automationStatus: "paused", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    const existing = await seedTweet(db, userId, "The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part.", { status: "published" });
    const fresh: GeneratedPost = { text: "Reliable automation is less about clever prompts and more about boring checks that catch the tenth run.", topic: "Reliability", angle: "Boring checks" };
    const ai = stubAi([[{ text: existing.content, topic: "Repeat", angle: "Repeat" }, fresh]]);
    const tweet = await generateTweetForUser(db, userId, { ai, trigger: "manual", now: NOW });
    expect(tweet.status).toBe("pending");
    expect(tweet.content).toBe(fresh.text);
    expect(ai.generate).toHaveBeenCalledTimes(1);
    expect(ai.generate.mock.calls[0][1].recentPosts).toContain(existing.content);
  });

  it("retries generation with a fresh call when every candidate in the first batch is a duplicate", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { automationStatus: "paused", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    const existing = await seedTweet(db, userId, "The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part.", { status: "published" });
    const fresh: GeneratedPost = { text: "Small models on your own hardware are becoming the pragmatic choice for everyday tasks.", topic: "Models", angle: "Small models" };
    const ai = stubAi([[{ text: existing.content, topic: "Repeat", angle: "Repeat" }], [fresh]]);
    const tweet = await generateTweetForUser(db, userId, { ai, trigger: "schedule", now: NOW });
    expect(tweet.content).toBe(fresh.text);
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });

  it("throws a clear error when no fresh angle can be found", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { automationStatus: "paused", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    const existing = await seedTweet(db, userId, "The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part.", { status: "published" });
    const ai = stubAi([[{ text: existing.content, topic: "Repeat", angle: "Repeat" }]]);
    await expect(generateTweetForUser(db, userId, { ai, trigger: "manual", now: NOW })).rejects.toMatchObject({ code: "DUPLICATE_EXHAUSTED" });
    expect(ai.generate).toHaveBeenCalledTimes(2);
  });

  it("requires a connected X account before autopilot generation", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "auto", automationStatus: "active", nextRunAt: new Date(NOW.getTime() + 3600_000) });
    const ai = stubAi([[{ text: "A perfectly good post that will never be used because X is not connected.", topic: "t", angle: "a" }]]);
    await expect(generateTweetForUser(db, userId, { ai, trigger: "manual", now: NOW })).rejects.toBeInstanceOf(GenerationError);
    await expect(generateTweetForUser(db, userId, { ai, trigger: "manual", now: NOW })).rejects.toMatchObject({ code: "X_NOT_CONNECTED" });
  });

  it("logs generation failures on a scheduled slot without crashing the tick", async () => {
    const { db } = await makeDb();
    const { userId } = await seedUser(db, { publishingMode: "manual", automationStatus: "active" });
    const failingAi = {
      provider: "openai" as const,
      isDemo: false,
      model: "stub",
      generate: vi.fn(async () => { throw new Error("provider down"); }),
    } as unknown as AiService;
    const summary = await runTick(db, { config: testConfig(), ai: failingAi, now: NOW });
    expect(summary.generated).toBe(0);
    expect(summary.skipped).toBe(1);
    const logs = await db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.userId, userId), eq(activityLog.type, "generation_failed")))
      .orderBy(desc(activityLog.createdAt));
    expect(logs).toHaveLength(1);
    const settingsRows = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId));
    expect(settingsRows[0].automationStatus).toBe("active");
    expect(settingsRows[0].nextRunAt?.getTime()).toBeGreaterThan(NOW.getTime());
  });
});
