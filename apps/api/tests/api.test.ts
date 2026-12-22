import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  activityLog,
  aiCredentials,
  openDb,
  settings as settingsTable,
  tweets,
  users,
  xAccounts,
  xOauthStates,
  type DbHandle,
} from "@cadence/db";
import {
  X_SCOPE_STRING,
  createAiService,
  decryptSecret,
  hashTweetContent,
  sha256Hex,
  type AppConfig,
} from "@cadence/core";
import { createApp } from "../src/app";

const KEY = "d".repeat(64);
const NOW = new Date("2026-12-21T10:00:00.000Z");
const handles: DbHandle[] = [];
const originalFetch = globalThis.fetch;

afterEach(async () => {
  globalThis.fetch = originalFetch;
  while (handles.length) {
    const handle = handles.pop();
    await handle?.close().catch(() => undefined);
  }
});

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
    demoEnabled: true,
    embedWorker: false,
    workerIntervalMs: 10_000,
    cronSecret: "",
    ...overrides,
    x,
  };
}

async function makeApp(configOverrides: Partial<AppConfig> = {}) {
  const handle = await openDb({ pglitePath: "memory://" });
  handles.push(handle);
  const config = testConfig(configOverrides);
  const ai = createAiService(config.ai);
  let now = new Date(NOW);
  const clock = () => now;
  const app = createApp({ db: handle.db, config, ai, clock });
  return {
    app,
    db: handle.db,
    config,
    ai,
    setNow: (next: Date) => { now = next; },
    advance: (ms: number) => { now = new Date(now.getTime() + ms); },
  };
}

function sessionCookie(res: Response): string {
  const header = res.headers.get("set-cookie") ?? "";
  const match = header.match(/cadence_session=[^;]+/);
  return match ? match[0] : "";
}

interface RequestOptions {
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
}

type JsonResponse = Omit<Response, "json"> & { json(): Promise<any> };

async function req(app: Awaited<ReturnType<typeof makeApp>>["app"], method: string, path: string, options: RequestOptions = {}): Promise<JsonResponse> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  const response = await app.request(`http://localhost${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  return response as JsonResponse;
}

async function signup(app: Awaited<ReturnType<typeof makeApp>>["app"], email = "ada@example.com", name = "Ada Lovelace") {
  const res = await req(app, "POST", "/api/auth/signup", {
    body: { name, email, password: "Testpass123", timezone: "UTC" },
    headers: { "x-forwarded-for": "203.0.113.10" },
  });
  const body = await res.json();
  return { res, body, cookie: sessionCookie(res) };
}

async function onboard(app: Awaited<ReturnType<typeof makeApp>>["app"], cookie: string, settings: Record<string, unknown> = {}) {
  const put = await req(app, "PUT", "/api/settings", {
    cookie,
    body: {
      niche: "business",
      audience: "Bootstrapped founders",
      keywords: ["pricing", "strategy"],
      tone: "Direct",
      style: "Short & punchy",
      personality: "Operator",
      intensity: 4,
      customInstructions: "No emojis. Keep it concrete.",
      timezone: "UTC",
      intervalMinutes: 240,
      publishingMode: "manual",
      ...settings,
    },
  });
  const complete = await req(app, "POST", "/api/onboarding/complete", { cookie, body: {} });
  return { put, complete };
}

async function connectSimulated(app: Awaited<ReturnType<typeof makeApp>>["app"], cookie: string) {
  return req(app, "POST", "/api/x/simulate", { cookie, body: {} });
}

describe("auth and account security", () => {
  it("signs up, stores a hashed password, persists sessions, logs out, and logs back in", async () => {
    const { app, db } = await makeApp();
    const { res, body, cookie } = await signup(app);
    expect(res.status).toBe(201);
    expect(body.user.email).toBe("ada@example.com");
    expect(body.user.passwordHash).toBeUndefined();
    expect(body.settings.niche).toBe("ai");
    expect(cookie).toMatch(/^cadence_session=/);
    expect(res.headers.get("set-cookie")).toContain("HttpOnly");
    expect(res.headers.get("set-cookie")).toContain("SameSite=Lax");

    const [row] = await db.select().from(users).where(eq(users.email, "ada@example.com"));
    expect(row.passwordHash.startsWith("scrypt$")).toBe(true);
    expect(row.passwordHash).not.toContain("Testpass123");

    const me = await req(app, "GET", "/api/auth/me", { cookie });
    expect(me.status).toBe(200);
    expect((await me.json()).user.name).toBe("Ada Lovelace");
    expect((await req(app, "GET", "/api/auth/me")).status).toBe(401);

    const duplicate = await req(app, "POST", "/api/auth/signup", {
      body: { name: "Other", email: "ADA@example.com", password: "Testpass123" },
      headers: { "x-forwarded-for": "203.0.113.11" },
    });
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).code).toBe("EMAIL_TAKEN");

    const logout = await req(app, "POST", "/api/auth/logout", { cookie, body: {} });
    expect(logout.status).toBe(200);
    expect((await req(app, "GET", "/api/auth/me", { cookie })).status).toBe(401);

    const wrong = await req(app, "POST", "/api/auth/login", {
      body: { email: "ada@example.com", password: "Wrongpass1" },
      headers: { "x-forwarded-for": "203.0.113.12" },
    });
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).code).toBe("INVALID_CREDENTIALS");

    const login = await req(app, "POST", "/api/auth/login", {
      body: { email: "ada@example.com", password: "Testpass123" },
      headers: { "x-forwarded-for": "203.0.113.13" },
    });
    expect(login.status).toBe(200);
    const newCookie = sessionCookie(login);
    expect(newCookie).not.toBe(cookie);
    expect((await req(app, "GET", "/api/auth/me", { cookie: newCookie })).status).toBe(200);
  });

  it("validates signup inputs", async () => {
    const { app } = await makeApp();
    const badEmail = await req(app, "POST", "/api/auth/signup", { body: { name: "A", email: "nope", password: "Testpass123" } });
    expect(badEmail.status).toBe(400);
    const weak = await req(app, "POST", "/api/auth/signup", { body: { name: "A", email: "a@example.com", password: "password" } });
    expect(weak.status).toBe(400);
    expect((await weak.json()).error).toMatch(/letter and one number/i);
    const short = await req(app, "POST", "/api/auth/signup", { body: { name: "A", email: "a@example.com", password: "abc1" } });
    expect(short.status).toBe(400);
    const blankName = await req(app, "POST", "/api/auth/signup", { body: { name: "   ", email: "a@example.com", password: "Testpass123" } });
    expect(blankName.status).toBe(400);
  });

  it("blocks cross-origin mutations and malformed payloads", async () => {
    const { app } = await makeApp();
    const evil = await req(app, "POST", "/api/auth/signup", {
      body: { name: "Eve", email: "eve@example.com", password: "Testpass123" },
      headers: { origin: "https://evil.example" },
    });
    expect(evil.status).toBe(403);
    expect((await evil.json()).code).toBe("CSRF_BLOCKED");

    const sameOrigin = await req(app, "POST", "/api/auth/signup", {
      body: { name: "Eve", email: "eve@example.com", password: "Testpass123" },
      headers: { origin: "http://localhost", host: "localhost" },
    });
    expect(sameOrigin.status).toBe(201);

    const allowedOrigin = await req(app, "POST", "/api/auth/login", {
      body: { email: "eve@example.com", password: "Testpass123" },
      headers: { origin: "http://localhost:5173" },
    });
    expect(allowedOrigin.status).toBe(200);

    const badJson = await app.request("http://localhost/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(badJson.status).toBe(400);
    const unknown = await req(app, "GET", "/api/does-not-exist");
    expect(unknown.status).toBe(404);
    expect((await unknown.json()).code).toBe("NOT_FOUND");
    expect(unknown.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("rate limits repeated failed logins for the same email", async () => {
    const { app } = await makeApp();
    await signup(app, "limit@example.com");
    let lastStatus = 0;
    let lastRetry = "";
    for (let i = 0; i < 11; i += 1) {
      const res = await req(app, "POST", "/api/auth/login", {
        body: { email: "limit@example.com", password: "Wrongpass9" },
        headers: { "x-forwarded-for": "198.51.100.7" },
      });
      lastStatus = res.status;
      lastRetry = res.headers.get("retry-after") ?? "";
      if (i < 10) expect(res.status).toBe(401);
    }
    expect(lastStatus).toBe(429);
    expect(Number(lastRetry)).toBeGreaterThan(0);
  });

  it("updates the account name", async () => {
    const { app } = await makeApp();
    const { cookie } = await signup(app);
    const updated = await req(app, "PATCH", "/api/auth/me", { cookie, body: { name: "Ada Byron" } });
    expect(updated.status).toBe(200);
    expect((await updated.json()).user.name).toBe("Ada Byron");
    expect((await req(app, "PATCH", "/api/auth/me", { cookie, body: { name: " " } })).status).toBe(400);
  });
});

describe("settings, onboarding, and scheduling state", () => {
  it("saves onboarding settings, validates them, and completes onboarding", async () => {
    const { app, db } = await makeApp();
    const { cookie } = await signup(app);

    const incomplete = await req(app, "POST", "/api/onboarding/complete", { cookie, body: {} });
    expect(incomplete.status).toBe(400);
    expect((await incomplete.json()).code).toBe("AUDIENCE_REQUIRED");

    const customMissing = await req(app, "PUT", "/api/settings", { cookie, body: { niche: "custom", customNiche: "" } });
    expect(customMissing.status).toBe(400);
    expect((await customMissing.json()).code).toBe("NICHE_REQUIRED");

    const badInterval = await req(app, "PUT", "/api/settings", { cookie, body: { intervalMinutes: 5 } });
    expect(badInterval.status).toBe(400);
    const badTimezone = await req(app, "PUT", "/api/settings", { cookie, body: { timezone: "Mars/Olympus" } });
    expect(badTimezone.status).toBe(400);
    const badTone = await req(app, "PUT", "/api/settings", { cookie, body: { tone: "Sarcastic" } });
    expect(badTone.status).toBe(400);

    const { put, complete } = await onboard(app, cookie);
    expect(put.status).toBe(200);
    expect(complete.status).toBe(200);
    const completed = await complete.json();
    expect(completed.settings.onboardingCompleted).toBe(true);
    expect(completed.settings.automationStatus).toBe("active");
    expect(completed.settings.publishingMode).toBe("manual");
    expect(completed.settings.intervalMinutes).toBe(240);
    expect(completed.settings.nextRunAt).toBe(new Date(NOW.getTime() + 240 * 60_000).toISOString());
    expect(completed.settings.keywords).toEqual(["pricing", "strategy"]);

    const rows = await db.select().from(settingsTable);
    expect(rows[0].customInstructions).toBe("No emojis. Keep it concrete.");

    const again = await req(app, "POST", "/api/onboarding/complete", { cookie, body: {} });
    expect(again.status).toBe(200);
    expect((await again.json()).settings.nextRunAt).toBe(completed.settings.nextRunAt);
  });

  it("requires a connected X account for autopilot after onboarding", async () => {
    const { app } = await makeApp();
    const { cookie } = await signup(app);
    await onboard(app, cookie);
    const auto = await req(app, "PUT", "/api/settings", { cookie, body: { publishingMode: "auto" } });
    expect(auto.status).toBe(409);
    expect((await auto.json()).code).toBe("X_NOT_CONNECTED");

    const resume = await req(app, "PUT", "/api/settings", { cookie, body: { automationStatus: "paused" } });
    expect(resume.status).toBe(200);
    expect((await resume.json()).settings.automationStatus).toBe("paused");
    const resumed = await req(app, "PUT", "/api/settings", { cookie, body: { automationStatus: "active" } });
    expect(resumed.status).toBe(200);
    const nextRunAt = new Date((await resumed.json()).settings.nextRunAt).getTime();
    expect(nextRunAt).toBe(NOW.getTime() + 240 * 60_000);
  });

  it("keeps the configured cadence when resuming or changing the posting interval", async () => {
    const { app, db } = await makeApp();
    const { cookie, body } = await signup(app);
    const { complete } = await onboard(app, cookie, { intervalMinutes: 180 });
    expect((await complete.json()).settings.nextRunAt).toBe(new Date(NOW.getTime() + 180 * 60_000).toISOString());

    await db
      .update(settingsTable)
      .set({ lastRunAt: new Date(NOW.getTime() - 5 * 60 * 60_000) })
      .where(eq(settingsTable.userId, body.user.id));

    const paused = await req(app, "PUT", "/api/settings", { cookie, body: { automationStatus: "paused" } });
    expect(paused.status).toBe(200);
    const resumed = await req(app, "PUT", "/api/settings", { cookie, body: { automationStatus: "active" } });
    expect(resumed.status).toBe(200);
    const resumedSettings = (await resumed.json()).settings;
    expect(resumedSettings.nextRunAt).toBe(new Date(NOW.getTime() + 180 * 60_000).toISOString());

    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, body.user.id));
    const resumedLog = logs.find((log) => log.type === "automation_resumed");
    expect(resumedLog?.message).not.toMatch(/shortly/i);
    expect((resumedLog?.meta as { nextRunAt?: string }).nextRunAt).toBe(resumedSettings.nextRunAt);

    const changed = await req(app, "PUT", "/api/settings", { cookie, body: { intervalMinutes: 120 } });
    expect(changed.status).toBe(200);
    expect((await changed.json()).settings.nextRunAt).toBe(new Date(NOW.getTime() + 120 * 60_000).toISOString());

    const shrunk = await req(app, "PUT", "/api/settings", { cookie, body: { intervalMinutes: 90 } });
    expect(shrunk.status).toBe(200);
    expect((await shrunk.json()).settings.nextRunAt).toBe(new Date(NOW.getTime() + 90 * 60_000).toISOString());

    expect((await req(app, "PUT", "/api/settings", { cookie, body: { automationStatus: "paused" } })).status).toBe(200);
    const pausedChange = await req(app, "PUT", "/api/settings", { cookie, body: { intervalMinutes: 60 } });
    expect(pausedChange.status).toBe(200);
    expect((await pausedChange.json()).settings.nextRunAt).toBe(new Date(NOW.getTime() + 90 * 60_000).toISOString());
    const resumedAgain = await req(app, "PUT", "/api/settings", { cookie, body: { automationStatus: "active" } });
    expect(resumedAgain.status).toBe(200);
    expect((await resumedAgain.json()).settings.nextRunAt).toBe(new Date(NOW.getTime() + 60 * 60_000).toISOString());
  });

  it("validates and persists post length preferences and reports word counts", async () => {
    const { app, db } = await makeApp();
    const { cookie } = await signup(app);
    const initial = await req(app, "GET", "/api/auth/me", { cookie });
    expect((await initial.json()).settings.postLength).toBe(200);

    for (const bad of [10, 265, 12.5, "200"]) {
      const res = await req(app, "PUT", "/api/settings", { cookie, body: { postLength: bad } });
      expect(res.status).toBe(400);
    }
    const min = await req(app, "PUT", "/api/settings", { cookie, body: { postLength: 11 } });
    expect(min.status).toBe(200);
    expect((await min.json()).settings.postLength).toBe(11);
    const max = await req(app, "PUT", "/api/settings", { cookie, body: { postLength: 264 } });
    expect(max.status).toBe(200);
    expect((await max.json()).settings.postLength).toBe(264);
    const [row] = await db.select().from(settingsTable);
    expect(row.postLength).toBe(264);

    await onboard(app, cookie, { postLength: 150 });
    const composed = await req(app, "POST", "/api/tweets", {
      cookie,
      body: { content: "Short and specific: pricing is a product decision." },
    });
    expect(composed.status).toBe(201);
    expect((await composed.json()).tweet.wordCount).toBe(8);
    const list = await (await req(app, "GET", "/api/tweets?view=pending", { cookie })).json();
    expect(list.items[0].wordCount).toBe(8);
  });

  it("converts queued autopilot drafts to pending when switching from auto to manual", async () => {
    const { app, db } = await makeApp();
    const { cookie } = await signup(app);
    await onboard(app, cookie);
    await connectSimulated(app, cookie);
    const auto = await req(app, "PUT", "/api/settings", { cookie, body: { publishingMode: "auto" } });
    expect(auto.status).toBe(200);
    const generated = await req(app, "POST", "/api/tweets/generate", { cookie, body: {} });
    expect(generated.status).toBe(201);
    const tweet = (await generated.json()).tweet;
    expect(tweet.status).toBe("queued");
    expect(tweet.queueReason).toBe("auto_schedule");

    const manual = await req(app, "PUT", "/api/settings", { cookie, body: { publishingMode: "manual" } });
    expect(manual.status).toBe(200);
    const [row] = await db.select().from(tweets).where(eq(tweets.id, tweet.id));
    expect(row.status).toBe("pending");
    expect(row.queueReason).toBeNull();
    expect(row.scheduledFor).toBeNull();
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, row.userId));
    expect(logs.some((log) => log.type === "mode_changed" && (log.meta as { converted?: number }).converted === 1)).toBe(true);
  });
});

describe("tweet content flows", () => {
  it("runs the full demo loop: seeded workspace, generate, approve, publish, reject", async () => {
    const { app } = await makeApp();
    const demo = await req(app, "POST", "/api/auth/demo", { body: { timezone: "Asia/Kolkata" }, headers: { "x-forwarded-for": "203.0.113.20" } });
    expect(demo.status).toBe(201);
    const demoBody = await demo.json();
    expect(demoBody.settings).toMatchObject({ timezone: "Asia/Kolkata" });
    expect(demoBody.xAccount).toMatchObject({ isSimulated: true });
    const cookie = sessionCookie(demo);

    const dashboard = await (await req(app, "GET", "/api/dashboard", { cookie })).json();
    expect(dashboard.user.isDemo).toBe(true);
    expect(dashboard.counts).toMatchObject({ pending: 2, published: 3, archived: 1 });
    expect(dashboard.xAccount.isSimulated).toBe(true);
    expect(dashboard.xAccount.accessTokenEnc).toBeUndefined();
    expect(dashboard.chart).toHaveLength(14);
    expect(dashboard.pendingPreview).toHaveLength(2);
    expect(dashboard.config.aiIsDemo).toBe(true);

    const generated = await req(app, "POST", "/api/tweets/generate", { cookie, body: {} });
    expect(generated.status).toBe(201);
    const draft = (await generated.json()).tweet;
    expect(draft.status).toBe("pending");
    expect(draft.content.length).toBeGreaterThan(40);
    expect(draft.content.length).toBeLessThanOrEqual(280);

    const approve = await req(app, "POST", `/api/tweets/${draft.id}/approve`, { cookie, body: {} });
    expect(approve.status).toBe(200);
    expect((await approve.json()).tweet.status).toBe("queued");
    const approveAgain = await req(app, "POST", `/api/tweets/${draft.id}/approve`, { cookie, body: {} });
    expect(approveAgain.status).toBe(409);
    expect((await approveAgain.json()).code).toBe("ALREADY_REVIEWED");

    const tick = await req(app, "POST", "/api/internal/tick", { body: {} });
    expect(tick.status).toBe(200);
    expect((await tick.json()).summary.published).toBeGreaterThanOrEqual(1);

    const published = await (await req(app, "GET", "/api/tweets?view=published", { cookie })).json();
    const fresh = published.items.find((item: { id: string }) => item.id === draft.id);
    expect(fresh.status).toBe("published");
    expect(fresh.simulated).toBe(true);
    expect(fresh.isSample).toBe(false);
    expect(fresh.xUrl).toBeNull();
    expect(published.items.some((item: { isSample: boolean }) => item.isSample)).toBe(true);
    expect(published.counts.published).toBe(4);

    const pendingBefore = await (await req(app, "GET", "/api/tweets?view=pending", { cookie })).json();
    const reject = await req(app, "POST", `/api/tweets/${pendingBefore.items[0].id}/reject`, { cookie, body: {} });
    expect(reject.status).toBe(200);
    expect((await reject.json()).tweet.status).toBe("rejected");
    const after = await (await req(app, "GET", "/api/tweets?view=pending", { cookie })).json();
    expect(after.counts.archived).toBe(2);
  });

  it("prevents duplicate manual posts and duplicate edits, validates length, cancels queued posts", async () => {
    const { app } = await makeApp();
    const { cookie } = await signup(app);
    await onboard(app, cookie);
    const connect = await connectSimulated(app, cookie);
    expect(connect.status).toBe(201);

    const textA = "Pricing is a product decision. Decide it before you build the feature.";
    const textB = "Distribution is a product decision. Pick two channels and show up for a year.";
    const createA = await req(app, "POST", "/api/tweets", { cookie, body: { content: textA } });
    expect(createA.status).toBe(201);
    const tweetA = (await createA.json()).tweet;
    expect(tweetA.status).toBe("pending");
    expect(tweetA.source).toBe("manual");

    const duplicate = await req(app, "POST", "/api/tweets", { cookie, body: { content: textA + "!" } });
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).code).toBe("DUPLICATE");

    const tooLong = await req(app, "POST", "/api/tweets", { cookie, body: { content: "x".repeat(281) } });
    expect(tooLong.status).toBe(400);
    expect((await tooLong.json()).code).toBe("INVALID_TWEET");

    const createB = await req(app, "POST", "/api/tweets", { cookie, body: { content: textB } });
    const tweetB = (await createB.json()).tweet;
    const dupEdit = await req(app, "PATCH", `/api/tweets/${tweetB.id}`, { cookie, body: { content: textA } });
    expect(dupEdit.status).toBe(409);
    expect((await dupEdit.json()).code).toBe("DUPLICATE");

    const edited = await req(app, "PATCH", `/api/tweets/${tweetB.id}`, { cookie, body: { content: textB + " Start today." } });
    expect(edited.status).toBe(200);
    const editedTweet = (await edited.json()).tweet;
    expect(editedTweet.editedByUser).toBe(true);
    expect(editedTweet.content).toContain("Start today.");

    const approve = await req(app, "POST", `/api/tweets/${tweetB.id}/approve`, { cookie, body: {} });
    expect(approve.status).toBe(200);
    const cancel = await req(app, "POST", `/api/tweets/${tweetB.id}/cancel`, { cookie, body: {} });
    expect(cancel.status).toBe(200);
    expect((await cancel.json()).tweet.status).toBe("cancelled");

    const tick = await req(app, "POST", "/api/internal/tick", { body: {} });
    expect((await tick.json()).summary.published).toBe(0);
    expect((await req(app, "GET", "/api/dashboard", { cookie }).then((r) => r.json())).counts.cancelled).toBeUndefined();
    expect((await req(app, "GET", "/api/dashboard", { cookie }).then((r) => r.json())).counts.archived).toBe(1);
  });

  it("requires X before approving and handles uncertain retries with confirmation", async () => {
    const { app, db } = await makeApp();
    const { cookie, body } = await signup(app);
    await onboard(app, cookie);
    const create = await req(app, "POST", "/api/tweets", { cookie, body: { content: "A draft created before connecting any X account at all." } });
    const tweet = (await create.json()).tweet;
    const noX = await req(app, "POST", `/api/tweets/${tweet.id}/approve`, { cookie, body: {} });
    expect(noX.status).toBe(409);
    expect((await noX.json()).code).toBe("X_NOT_CONNECTED");

    await connectSimulated(app, cookie);
    const content = "An uncertain post that may already be live on X.";
    await db.insert(tweets).values({
      id: "uncertain-1",
      userId: body.user.id,
      content,
      status: "failed",
      errorCode: "publish_uncertain",
      errorMessage: "X didn't confirm whether this post was published.",
      contentHash: hashTweetContent(content),
      attemptCount: 1,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const retryNoConfirm = await req(app, "POST", "/api/tweets/uncertain-1/retry", { cookie, body: {} });
    expect(retryNoConfirm.status).toBe(409);
    expect((await retryNoConfirm.json()).code).toBe("CONFIRM_UNCERTAIN");
    const retry = await req(app, "POST", "/api/tweets/uncertain-1/retry", { cookie, body: { confirmUncertain: true } });
    expect(retry.status).toBe(200);
    const retried = (await retry.json()).tweet;
    expect(retried.status).toBe("queued");
    expect(retried.attemptCount).toBe(0);
    expect(retried.errorCode).toBeNull();
  });

  it("handles pagination with cursors and view validation", async () => {
    const { app, db } = await makeApp();
    const { cookie, body } = await signup(app);
    await onboard(app, cookie);
    for (let i = 0; i < 5; i += 1) {
      const content = `Manual draft number ${i + 1} with a distinct topic sentence for pagination.`;
      await db.insert(tweets).values({
        id: `page-${i}`,
        userId: body.user.id,
        content,
        status: "pending",
        contentHash: hashTweetContent(content),
        source: "manual",
        createdAt: new Date(NOW.getTime() + i * 1000),
        updatedAt: new Date(NOW.getTime() + i * 1000),
      });
    }
    const first = await (await req(app, "GET", "/api/tweets?view=pending&limit=2", { cookie })).json();
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    expect(first.counts.pending).toBe(5);
    const second = await (await req(app, "GET", `/api/tweets?view=pending&limit=2&cursor=${encodeURIComponent(first.nextCursor)}`, { cookie })).json();
    expect(second.items).toHaveLength(2);
    expect(new Set([...first.items, ...second.items].map((t: { id: string }) => t.id)).size).toBe(4);
    expect((await req(app, "GET", "/api/tweets?view=banana", { cookie })).status).toBe(400);
    expect((await req(app, "GET", "/api/tweets?view=pending&cursor=broken", { cookie })).status).toBe(400);
  });

  it("returns cached dashboard fields and validates unauthenticated access", async () => {
    const { app } = await makeApp();
    expect((await req(app, "GET", "/api/dashboard")).status).toBe(401);
    expect((await req(app, "GET", "/api/tweets")).status).toBe(401);
    expect((await req(app, "POST", "/api/tweets/generate", { body: {} })).status).toBe(401);
    const health = await (await req(app, "GET", "/api/health")).json();
    expect(health.ok).toBe(true);
    expect(health.worker.online).toBe(false);
    const config = await (await req(app, "GET", "/api/config")).json();
    expect(config).toMatchObject({ demoEnabled: true, xConfigured: false, aiIsDemo: true });
  });
});

describe("X OAuth and simulation", () => {
  const xConfig: AppConfig["x"] = {
    clientId: "cid",
    clientSecret: "sec",
    redirectUri: "http://localhost:8787/api/x/callback",
    apiBaseUrl: "https://api.x.com",
    configured: true,
  };

  it("completes OAuth with PKCE, stores encrypted tokens, consumes state once, and rejects replays", async () => {
    const { app, db, config } = await makeApp({ x: xConfig, demoEnabled: false });
    const { cookie, body } = await signup(app);
    await onboard(app, cookie);

    const connectRes = await req(app, "GET", "/api/x/connect", { cookie });
    expect(connectRes.status).toBe(200);
    const url = new URL((await connectRes.json()).url);
    const state = url.searchParams.get("state")!;
    const challenge = url.searchParams.get("code_challenge")!;
    expect(state).toBeTruthy();
    expect(url.searchParams.get("scope")).toBe(X_SCOPE_STRING);
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:8787/api/x/callback");

    const [stateRow] = await db.select().from(xOauthStates).where(eq(xOauthStates.userId, body.user.id));
    expect(stateRow.stateHash).toBe(sha256Hex(state));
    expect(stateRow.stateHash).not.toBe(state);
    expect(createHash("sha256").update(stateRow.codeVerifier).digest("base64url")).toBe(challenge);

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const target = String(input);
      if (target.endsWith("/2/oauth2/token")) {
        const form = new URLSearchParams(String(init?.body));
        expect(form.get("code")).toBe("auth-code-1");
        expect(form.get("code_verifier")).toBe(stateRow.codeVerifier);
        expect(form.get("redirect_uri")).toBe(stateRow.redirectUri);
        expect((init?.headers as Record<string, string>).authorization).toBe("Basic " + Buffer.from("cid:sec").toString("base64"));
        return new Response(JSON.stringify({ access_token: "at-real-123", refresh_token: "rt-real-456", expires_in: 7200, scope: X_SCOPE_STRING, token_type: "bearer" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (target.includes("/2/users/me")) {
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer at-real-123");
        return new Response(JSON.stringify({ data: { id: "555", name: "Ada Lovelace", username: "ada", profile_image_url: "https://pbs.twimg.com/a.jpg" } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error("Unexpected fetch: " + target);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const callback = await req(app, "GET", `/api/x/callback?state=${encodeURIComponent(state)}&code=auth-code-1`, { cookie });
    expect(callback.status).toBe(302);
    const location = new URL(callback.headers.get("location")!);
    expect(location.origin).toBe("http://localhost:5173");
    expect(location.pathname).toBe("/app/settings");
    expect(location.searchParams.get("x")).toBe("connected");

    const [account] = await db.select().from(xAccounts).where(eq(xAccounts.userId, body.user.id));
    expect(account.isSimulated).toBe(false);
    expect(account.username).toBe("ada");
    expect(account.xUserId).toBe("555");
    expect(account.needsReconnect).toBe(false);
    expect(account.accessTokenEnc).not.toContain("at-real-123");
    expect(decryptSecret(account.accessTokenEnc!, config.tokenKey)).toBe("at-real-123");
    expect(decryptSecret(account.refreshTokenEnc!, config.tokenKey)).toBe("rt-real-456");
    expect(account.tokenExpiresAt?.toISOString()).toBe(new Date(NOW.getTime() + 7200_000).toISOString());
    expect(await db.select().from(xOauthStates)).toHaveLength(0);

    const me = await (await req(app, "GET", "/api/auth/me", { cookie })).json();
    expect(me.xAccount.username).toBe("ada");
    expect(me.xAccount.accessTokenEnc).toBeUndefined();
    expect(me.xAccount.refreshTokenEnc).toBeUndefined();

    const replay = await req(app, "GET", `/api/x/callback?state=${encodeURIComponent(state)}&code=auth-code-1`, { cookie });
    expect(replay.status).toBe(302);
    const replayLocation = new URL(replay.headers.get("location")!);
    expect(replayLocation.searchParams.get("x")).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("handles denied authorization, tampered state, and missing state cookies safely", async () => {
    const { app, db } = await makeApp({ x: xConfig });
    const { cookie, body } = await signup(app);
    await onboard(app, cookie);
    const denied = await req(app, "GET", "/api/x/callback?error=access_denied", { cookie });
    expect(denied.status).toBe(302);
    const deniedLocation = new URL(denied.headers.get("location")!);
    expect(deniedLocation.pathname).toBe("/app/settings");
    expect(deniedLocation.searchParams.get("x")).toBe("error");
    expect(deniedLocation.searchParams.get("message")).toMatch(/cancelled/i);

    const noCookie = await req(app, "GET", "/api/x/callback?state=abc&code=def");
    expect(noCookie.status).toBe(302);
    expect(new URL(noCookie.headers.get("location")!).pathname).toBe("/login");

    const connectRes = await req(app, "GET", "/api/x/connect", { cookie });
    expect(connectRes.status).toBe(200);
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const tampered = await req(app, "GET", "/api/x/callback?state=wrong-state&code=abc", { cookie });
    expect(tampered.status).toBe(302);
    expect(new URL(tampered.headers.get("location")!).searchParams.get("x")).toBe("error");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await db.select().from(xAccounts)).toHaveLength(0);
    expect(body.user.id).toBeTruthy();
  });

  it("reports a clear error when X is not configured, and allows simulated X only with demo enabled", async () => {
    const unconfigured = await makeApp();
    const { cookie } = await signup(unconfigured.app);
    const connect = await req(unconfigured.app, "GET", "/api/x/connect", { cookie });
    expect(connect.status).toBe(503);
    expect((await connect.json()).code).toBe("X_NOT_CONFIGURED");
    const simulate = await connectSimulated(unconfigured.app, cookie);
    expect(simulate.status).toBe(201);
    expect((await simulate.json()).xAccount.isSimulated).toBe(true);

    const noDemo = await makeApp({ demoEnabled: false, x: xConfig });
    const signupNoDemo = await signup(noDemo.app);
    const denied = await connectSimulated(noDemo.app, signupNoDemo.cookie);
    expect(denied.status).toBe(403);
    expect((await denied.json()).code).toBe("SIMULATION_DISABLED");
    const demoSignup = await req(noDemo.app, "POST", "/api/auth/demo", { body: {} });
    expect(demoSignup.status).toBe(404);
  });

  it("cancels queued posts, pauses automation, and removes the account on disconnect", async () => {
    const { app, db } = await makeApp();
    const demo = await req(app, "POST", "/api/auth/demo", { body: {} });
    const cookie = sessionCookie(demo);
    const pending = await (await req(app, "GET", "/api/tweets?view=pending", { cookie })).json();
    const target = pending.items[0];
    await req(app, "POST", `/api/tweets/${target.id}/approve`, { cookie, body: {} });

    const disconnect = await req(app, "POST", "/api/x/disconnect", { cookie, body: {} });
    expect(disconnect.status).toBe(200);
    const body = await disconnect.json();
    expect(body.ok).toBe(true);
    expect(body.cancelledQueued).toBe(1);

    const [account] = await db.select().from(xAccounts);
    expect(account).toBeUndefined();
    const [tweet] = await db.select().from(tweets).where(eq(tweets.id, target.id));
    expect(tweet.status).toBe("cancelled");
    expect(tweet.errorCode).toBe("x_disconnected");
    const [settingsRow] = await db.select().from(settingsTable);
    expect(settingsRow.automationStatus).toBe("paused");
    const tick = await req(app, "POST", "/api/internal/tick", { body: {} });
    expect((await tick.json()).summary.published).toBe(0);
  });
});

describe("internal endpoints and production guards", () => {
  it("protects the tick endpoint with CRON_SECRET when configured", async () => {
    const { app } = await makeApp({ cronSecret: "cron-secret-123" });
    const unauthorized = await req(app, "POST", "/api/internal/tick", { body: {} });
    expect(unauthorized.status).toBe(401);
    const wrong = await req(app, "POST", "/api/internal/tick", { body: {}, headers: { authorization: "Bearer nope" } });
    expect(wrong.status).toBe(401);
    const allowed = await req(app, "GET", "/api/internal/tick", { headers: { authorization: "Bearer cron-secret-123" } });
    expect(allowed.status).toBe(200);
    expect((await allowed.json()).ok).toBe(true);
  });

  it("refuses cron ticks in production when no secret is configured", async () => {
    const { app } = await makeApp({ isProd: true, cronSecret: "" });
    const res = await req(app, "POST", "/api/internal/tick", { body: {} });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("CRON_NOT_CONFIGURED");
  });
});

const QUOTA_POSTS = [
  "Pricing decisions belong before the build, not after the invoice arrives.",
  "Distribution channels quietly rewrite the roadmap when margins get thin.",
  "Hiring slowly costs less than correcting a hurried org chart later.",
  "Sleep deprivation masquerades as ambition across most early-stage teams.",
  "Local models change the economics of small product experiments overnight.",
];
const GATE_MESSAGE = "You've used your 3 free generations. Connect your own AI API key to continue.";
const REAL_AI = { provider: "openai" as const, apiKey: "sk-shared-server-key", model: "gpt-test", baseUrl: "https://api.openai.com/v1", isDemo: false };

function stubProviderFetch() {
  let index = 0;
  const seen: Array<{ url: string; authorization: string }> = [];
  const impl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const authorization = String((init?.headers as Record<string, string> | undefined)?.authorization ?? "");
    seen.push({ url, authorization });
    if (url.endsWith("/models")) {
      return new Response(JSON.stringify({ data: [{ id: "gpt-test" }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    const text = QUOTA_POSTS[index % QUOTA_POSTS.length];
    index += 1;
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify({ posts: [{ text, topic: "Strategy", angle: "Observation" }] }) } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  globalThis.fetch = impl as unknown as typeof fetch;
  return { impl, seen };
}

describe("free generations and bring-your-own AI key", () => {
  it("allows three drafts per account, then requires the user's own key", async () => {
    const { app } = await makeApp({ ai: REAL_AI });
    const { seen } = stubProviderFetch();
    const { cookie } = await signup(app, "quota@example.com", "Quota User");
    await onboard(app, cookie);

    for (let index = 0; index < 3; index += 1) {
      const res = await req(app, "POST", "/api/tweets/generate", { cookie, body: {} });
      expect(res.status).toBe(201);
    }

    const blocked = await req(app, "POST", "/api/tweets/generate", { cookie, body: {} });
    expect(blocked.status).toBe(402);
    const blockedBody = await blocked.json();
    expect(blockedBody.code).toBe("FREE_GENERATIONS_EXHAUSTED");
    expect(blockedBody.error).toBe(GATE_MESSAGE);

    const status = await (await req(app, "GET", "/api/ai", { cookie })).json();
    expect(status.ai.freeGenerations).toEqual({ limit: 3, used: 3, remaining: 0, enforced: true });
    expect(status.ai.ownKey).toBeNull();
    expect(status.ai.gateMessage).toBe(GATE_MESSAGE);
    expect(status.ai.shared).toMatchObject({ available: true, isDemo: false, provider: "openai" });

    const sharedCalls = seen.filter((entry) => entry.url.endsWith("/chat/completions"));
    expect(sharedCalls).toHaveLength(3);
    expect(sharedCalls.every((entry) => entry.authorization === "Bearer sk-shared-server-key")).toBe(true);

    const dashboard = await (await req(app, "GET", "/api/dashboard", { cookie })).json();
    expect(dashboard.ai.freeGenerations.remaining).toBe(0);
    expect(JSON.stringify(dashboard)).not.toContain("sk-shared-server-key");
  });

  it("accepts a verified personal key, uses it for generation, and never returns it", async () => {
    const { app, db } = await makeApp({ ai: REAL_AI });
    const { seen } = stubProviderFetch();
    const { cookie, body } = await signup(app, "ownkey@example.com", "Own Key");
    await onboard(app, cookie);

    const badKey = await req(app, "PUT", "/api/ai/key", { cookie, body: { provider: "openai", apiKey: "sk-too-short" } });
    expect(badKey.status).toBe(400);

    const ownKey = "sk-user-owned-key-9876";
    const saved = await req(app, "PUT", "/api/ai/key", { cookie, body: { provider: "openai", apiKey: ownKey } });
    expect(saved.status).toBe(200);
    const savedBody = await saved.json();
    expect(savedBody.ai.ownKey).toMatchObject({ provider: "openai", providerLabel: "OpenAI", model: "gpt-4.1-mini", masked: "••••••••9876" });
    expect(JSON.stringify(savedBody)).not.toContain(ownKey);

    const [row] = await db.select().from(aiCredentials).where(eq(aiCredentials.userId, body.user.id));
    expect(row.apiKeyEnc).not.toContain(ownKey);
    expect(row.provider).toBe("openai");

    const me = await (await req(app, "GET", "/api/auth/me", { cookie })).json();
    expect(JSON.stringify(me)).not.toContain(ownKey);

    const before = seen.length;
    for (let index = 0; index < 4; index += 1) {
      const res = await req(app, "POST", "/api/tweets/generate", { cookie, body: {} });
      expect(res.status).toBe(201);
    }
    const ownCalls = seen.slice(before).filter((entry) => entry.url.endsWith("/chat/completions"));
    expect(ownCalls.length).toBeGreaterThanOrEqual(4);
    expect(ownCalls.every((entry) => entry.authorization === `Bearer ${ownKey}`)).toBe(true);

    const after = await (await req(app, "GET", "/api/ai", { cookie })).json();
    expect(after.ai.freeGenerations.used).toBe(0);

    const removed = await req(app, "DELETE", "/api/ai/key", { cookie });
    expect(removed.status).toBe(200);
    const removedBody = await removed.json();
    expect(removedBody.ai.ownKey).toBeNull();
    expect(removedBody.ai.freeGenerations.remaining).toBe(3);

    const backToShared = await req(app, "POST", "/api/tweets/generate", { cookie, body: {} });
    expect(backToShared.status).toBe(201);
    expect(seen[seen.length - 1]?.authorization).toBe("Bearer sk-shared-server-key");
    const finalStatus = await (await req(app, "GET", "/api/ai", { cookie })).json();
    expect(finalStatus.ai.freeGenerations.remaining).toBe(2);
  });

  it("keeps the allowance per account, not per browser or IP", async () => {
    const { app } = await makeApp({ ai: REAL_AI });
    stubProviderFetch();
    const first = await signup(app, "one@example.com", "One");
    await onboard(app, first.cookie);
    for (let index = 0; index < 3; index += 1) {
      await req(app, "POST", "/api/tweets/generate", { cookie: first.cookie, body: {} });
    }
    expect((await req(app, "POST", "/api/tweets/generate", { cookie: first.cookie, body: {} })).status).toBe(402);

    const second = await signup(app, "two@example.com", "Two");
    await onboard(app, second.cookie);
    expect((await req(app, "POST", "/api/tweets/generate", { cookie: second.cookie, body: {} })).status).toBe(201);
  });

  it("reports demo writers as unmetered and rejects unsupported providers", async () => {
    const { app } = await makeApp();
    const { cookie } = await signup(app, "demo-ai@example.com", "Demo AI");
    await onboard(app, cookie);
    const status = await (await req(app, "GET", "/api/ai", { cookie })).json();
    expect(status.ai.freeGenerations).toMatchObject({ enforced: false, limit: 3, remaining: 3 });
    expect(status.ai.shared).toMatchObject({ available: false, isDemo: true });
    for (let index = 0; index < 4; index += 1) {
      expect((await req(app, "POST", "/api/tweets/generate", { cookie, body: {} })).status).toBe(201);
    }

    const unsupported = await req(app, "PUT", "/api/ai/key", { cookie, body: { provider: "mystery", apiKey: "sk-some-long-key-value" } });
    expect(unsupported.status).toBe(400);
  });

  it("refuses a key the provider rejects", async () => {
    const { app } = await makeApp({ ai: REAL_AI });
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 })) as unknown as typeof fetch;
    const { cookie } = await signup(app, "badkey@example.com", "Bad Key");
    await onboard(app, cookie);
    const res = await req(app, "PUT", "/api/ai/key", { cookie, body: { provider: "openai", apiKey: "sk-rejected-key-000000" } });
    expect(res.status).toBe(400);
    const payload = await res.json();
    expect(payload.code).toBe("AI_KEY_INVALID");
    expect(payload.error).toMatch(/rejected this key/i);
    expect(JSON.stringify(payload)).not.toContain("sk-rejected-key-000000");
  });
});
