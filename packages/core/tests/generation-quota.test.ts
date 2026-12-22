import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  activityLog,
  aiCredentials,
  openDb,
  settings as settingsTable,
  users,
  xAccounts,
  type Db,
  type DbHandle,
} from "@cadence/db";
import {
  FREE_GENERATION_LIMIT,
  GenerationError,
  encryptSecret,
  generateTweetForUser,
  runTick,
  type AiService,
  type AppConfig,
} from "../src/index";

const KEY = "e".repeat(64);
const NOW = new Date("2026-12-22T09:00:00.000Z");
const GATE_MESSAGE = "You've used your 3 free generations. Connect your own AI API key to continue.";

function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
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
    ai: { provider: "openai", apiKey: "sk-shared-server", model: "gpt-test", baseUrl: "https://api.openai.com/v1", isDemo: false },
    aiUserBaseUrl: "",
    x: { clientId: "", clientSecret: "", redirectUri: "http://localhost:8787/api/x/callback", apiBaseUrl: "https://api.x.com", configured: false },
    demoEnabled: true,
    embedWorker: false,
    workerIntervalMs: 10_000,
    cronSecret: "",
    ...overrides,
  };
}

const handles: DbHandle[] = [];
afterEach(async () => {
  while (handles.length) {
    const handle = handles.pop();
    await handle?.close().catch(() => undefined);
  }
});

async function makeDb(): Promise<Db> {
  const handle = await openDb({ pglitePath: "memory://" });
  handles.push(handle);
  return handle.db;
}

async function seedUser(db: Db, overrides: Partial<typeof settingsTable.$inferInsert> = {}) {
  const userId = randomUUID();
  await db.insert(users).values({
    id: userId,
    name: "Quota User",
    email: `${userId}@example.com`,
    passwordHash: "x",
    createdAt: NOW,
    updatedAt: NOW,
  });
  const rows = await db
    .insert(settingsTable)
    .values({
      userId,
      niche: "ai",
      audience: "founders",
      keywords: ["AI agents"],
      onboardingCompletedAt: NOW,
      automationStatus: "paused",
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    })
    .returning();
  return { userId, settings: rows[0] };
}

const DISTINCT_POSTS = [
  "Pricing decisions belong before the build, not after the invoice arrives.",
  "Distribution channels quietly rewrite the roadmap when margins get thin.",
  "Hiring slowly costs less than correcting a hurried org chart later.",
  "Sleep deprivation masquerades as ambition across most early-stage teams.",
  "Local models change the economics of small product experiments overnight.",
  "Writing clearly is still the highest leverage debugging tool you own.",
  "Boring infrastructure is a competitive advantage nobody brags about.",
  "Interview questions reveal more about the interviewer than the candidate.",
  "Caching decisions are product decisions wearing engineering costumes.",
  "Churn interviews are cheap research most teams refuse to fund.",
];

let counter = 0;
function nextPost(topic = "Strategy") {
  const text = DISTINCT_POSTS[counter % DISTINCT_POSTS.length];
  counter += 1;
  return { text, topic, angle: "Observation" };
}

function stubAi(isDemo = false): AiService {
  return {
    provider: "openai",
    isDemo,
    model: "stub",
    async generate() {
      return [nextPost()];
    },
  };
}

function sharedKeyFetch() {
  const calls: string[] = [];
  const impl = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
    calls.push(String((init?.headers as Record<string, string> | undefined)?.authorization ?? ""));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify({ posts: [nextPost()] }) } }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

async function usedFreeGenerations(db: Db, userId: string): Promise<number> {
  const rows = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId)).limit(1);
  return rows[0].freeGenerationsUsed;
}

describe("free generation allowance", () => {
  it("allows three drafts on the shared key, then blocks with the exact message", async () => {
    const db = await makeDb();
    const { userId } = await seedUser(db);
    const config = testConfig();
    const ai = stubAi();

    for (let index = 0; index < FREE_GENERATION_LIMIT; index += 1) {
      const tweet = await generateTweetForUser(db, userId, { ai, trigger: "manual", now: NOW, config });
      expect(tweet.status).toBe("pending");
    }
    expect(await usedFreeGenerations(db, userId)).toBe(FREE_GENERATION_LIMIT);

    await expect(
      generateTweetForUser(db, userId, { ai, trigger: "manual", now: NOW, config }),
    ).rejects.toMatchObject({ code: "FREE_GENERATIONS_EXHAUSTED", message: GATE_MESSAGE });
    expect(await usedFreeGenerations(db, userId)).toBe(FREE_GENERATION_LIMIT);
  });

  it("does not spend a free generation when the provider fails", async () => {
    const db = await makeDb();
    const { userId } = await seedUser(db);
    const failing: AiService = {
      provider: "openai",
      isDemo: false,
      model: "stub",
      async generate() {
        throw new Error("provider exploded");
      },
    };
    await expect(
      generateTweetForUser(db, userId, { ai: failing, trigger: "manual", now: NOW, config: testConfig() }),
    ).rejects.toThrow();
    expect(await usedFreeGenerations(db, userId)).toBe(0);
  });

  it("uses the user's own key without touching the free allowance", async () => {
    const db = await makeDb();
    const { userId } = await seedUser(db);
    await db.insert(aiCredentials).values({
      userId,
      provider: "openai",
      model: "gpt-user-owned",
      apiKeyEnc: encryptSecret("sk-user-own-key", KEY),
      createdAt: NOW,
      updatedAt: NOW,
    });
    const { impl, calls } = sharedKeyFetch();

    for (let index = 0; index < 5; index += 1) {
      const tweet = await generateTweetForUser(db, userId, {
        ai: stubAi(),
        trigger: "manual",
        now: NOW,
        config: testConfig(),
        fetchImpl: impl,
      });
      expect(tweet.status).toBe("pending");
    }
    expect(await usedFreeGenerations(db, userId)).toBe(0);
    expect(calls.length).toBeGreaterThanOrEqual(5);
    expect(calls.every((header) => header === "Bearer sk-user-own-key")).toBe(true);
  });

  it("fails clearly when the stored key cannot be decrypted", async () => {
    const db = await makeDb();
    const { userId } = await seedUser(db);
    await db.insert(aiCredentials).values({
      userId,
      provider: "openai",
      model: "gpt-user-owned",
      apiKeyEnc: "v1.notarealkey",
      createdAt: NOW,
      updatedAt: NOW,
    });
    await expect(
      generateTweetForUser(db, userId, { ai: stubAi(), trigger: "manual", now: NOW, config: testConfig() }),
    ).rejects.toBeInstanceOf(GenerationError);
    expect(await usedFreeGenerations(db, userId)).toBe(0);
  });

  it("pauses autopilot when the allowance is gone instead of retrying every tick", async () => {
    const db = await makeDb();
    const { userId } = await seedUser(db, {
      automationStatus: "active",
      nextRunAt: new Date(NOW.getTime() - 60_000),
      freeGenerationsUsed: FREE_GENERATION_LIMIT,
    });
    await db.insert(xAccounts).values({
      id: randomUUID(),
      userId,
      xUserId: "sim_q",
      username: "quota",
      name: "Quota User",
      isSimulated: true,
      needsReconnect: false,
      scopes: "tweet.read tweet.write users.read offline.access",
      connectedAt: NOW,
      updatedAt: NOW,
    });

    const summary = await runTick(db, { config: testConfig(), ai: stubAi(), now: NOW, workerId: "test" });
    expect(summary.generated).toBe(0);
    expect(summary.skipped).toBeGreaterThanOrEqual(1);

    const rows = await db.select().from(settingsTable).where(eq(settingsTable.userId, userId)).limit(1);
    expect(rows[0].automationStatus).toBe("paused");
    const logs = await db.select().from(activityLog).where(eq(activityLog.userId, userId));
    expect(logs.some((log) => log.type === "automation_paused" && (log.meta as { reason?: string }).reason === "free_generations_exhausted")).toBe(true);
    expect(logs.some((log) => log.message.includes("3 free generations"))).toBe(true);
  });
});
