import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  AIError,
  XApiError,
  buildSystemPrompt,
  buildXAuthorizeUrl,
  checkDuplicate,
  countWords,
  createAiService,
  createPkcePair,
  createXPost,
  decryptSecret,
  encryptSecret,
  exchangeXCode,
  fetchXMe,
  getTweetLength,
  hashPassword,
  hashTweetContent,
  jaccardSimilarity,
  parseAiPosts,
  postLengthRange,
  refreshXToken,
  validateTweetContent,
  verifyPassword,
  type GenerationProfile,
} from "../src/index";

const KEY = "a".repeat(64);

const profile: GenerationProfile = {
  niche: "ai",
  customNiche: "",
  keywords: ["AI agents", "LLMs"],
  audience: "founders and operators",
  tone: "Analytical",
  style: "Insight-led",
  personality: "Builder",
  intensity: 4,
  language: "English",
  emojiLevel: "sparing",
  hashtagLevel: "none",
  customInstructions: "Never use the word leverage.",
  postLength: 200,
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

describe("crypto", () => {
  it("hashes and verifies passwords with scrypt", async () => {
    const hash = await hashPassword("CorrectHorse1");
    expect(hash.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(hash).not.toContain("CorrectHorse1");
    expect(await verifyPassword("CorrectHorse1", hash)).toBe(true);
    expect(await verifyPassword("correcthorse1", hash)).toBe(false);
    expect(await verifyPassword("CorrectHorse1", "not-a-hash")).toBe(false);
  });

  it("encrypts and decrypts tokens with AES-256-GCM", () => {
    const encrypted = encryptSecret("super-secret-token", KEY);
    expect(encrypted).not.toContain("super-secret-token");
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(decryptSecret(encrypted, KEY)).toBe("super-secret-token");
    expect(() => decryptSecret(encrypted, "b".repeat(64))).toThrow();
    const parts = encrypted.split(".");
    parts[2] = parts[2].slice(0, -2) + "aa";
    expect(() => decryptSecret(parts.join("."), KEY)).toThrow();
  });

  it("accepts base64 keys as well as hex", () => {
    const base64Key = Buffer.alloc(32, 7).toString("base64");
    const encrypted = encryptSecret("abc", base64Key);
    expect(decryptSecret(encrypted, base64Key)).toBe("abc");
    expect(() => encryptSecret("abc", "too-short")).toThrow();
  });
});

describe("tweet validation and duplicate detection", () => {
  it("counts plain text, URLs and emoji the way X does", () => {
    expect(getTweetLength("Hello world")).toBe(11);
    expect(getTweetLength("Read this: https://example.com/a/very/long/url/that/keeps/going")).toBe(34);
    expect(getTweetLength("Ship it 🚀")).toBe(10);
  });

  it("normalises and validates content", () => {
    const result = validateTweetContent("  First line  \r\n\r\n\r\nSecond line\u200B  ");
    expect(result.ok).toBe(true);
    expect(result.content).toBe("First line\n\nSecond line");
    expect(validateTweetContent("   ").ok).toBe(false);
    expect(validateTweetContent("x".repeat(281)).ok).toBe(false);
    expect(validateTweetContent("hello\u0000world").ok).toBe(false);
  });

  it("allows URLs up to the full 280 weighted characters", () => {
    const text = "x".repeat(255) + " https://example.com";
    expect(getTweetLength(text)).toBe(279);
    expect(validateTweetContent(text).ok).toBe(true);
    expect(validateTweetContent("x".repeat(258) + " https://example.com").ok).toBe(false);
  });

  it("counts words and builds a tolerant range around the target post length", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   ")).toBe(0);
    expect(countWords("One two   three\nfour")).toBe(4);
    expect(countWords("Ship it 🚀")).toBe(3);
    expect(postLengthRange(200)).toMatchObject({ target: 200, min: 170, max: 230 });
    expect(postLengthRange(1)).toMatchObject({ target: 11, min: 11, max: 17 });
    expect(postLengthRange(999)).toMatchObject({ target: 264, min: 224, max: 264 });
    expect(postLengthRange(undefined).target).toBe(200);
    for (const target of [11, 40, 80, 120, 200, 264]) {
      const range = postLengthRange(target);
      expect(range.min).toBeGreaterThanOrEqual(11);
      expect(range.max).toBeLessThanOrEqual(264);
      expect(range.min).toBeLessThanOrEqual(target);
      expect(range.max).toBeGreaterThanOrEqual(target);
      expect(range.target).toBe(target);
    }
  });

  it("flags exact and near duplicates", () => {
    const existing = [
      { id: "a", content: "The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part." },
      { id: "b", content: "Pricing is a product decision. Decide it before you build the feature." },
    ];
    expect(checkDuplicate("The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part!", existing).duplicate).toBe(true);
    expect(checkDuplicate("The best AI products won't feel like chat. They'll feel like a colleague who already did the boring part.", existing, { excludeId: "a" }).duplicate).toBe(false);
    expect(jaccardSimilarity("Prompting is a skill. Taste is a moat.", "Prompting is a skill. Taste is a moat.")).toBe(1);
    expect(hashTweetContent("Hello,   world! https://a.example/x")).toBe(hashTweetContent("hello world https://b.example/y"));
    expect(checkDuplicate("Completely unrelated thought about urban gardens and public space.", existing).duplicate).toBe(false);
  });
});

describe("AI prompt and providers", () => {
  it("builds a detailed brief that includes niche, voice, recent posts and guardrails", () => {
    const prompt = buildSystemPrompt(profile as never, ["Old post one", "Old post two"]);
    expect(prompt).toContain("AI & Technology");
    expect(prompt).toContain("founders and operators");
    expect(prompt).toContain("Never use the word leverage.");
    expect(prompt).toContain("280 characters");
    expect(prompt).toContain("game-changer");
    expect(prompt).toContain("Do not use any hashtags.");
    expect(prompt).toContain("Include exactly 1 emoji per post");
    expect(prompt).toContain(profile.tone);
    expect(prompt).toContain(profile.personality);
    const range = postLengthRange(profile.postLength);
    expect(prompt).toContain(`should land close to ${range.target} characters`);
    expect(prompt).toContain(`${range.min}–${range.max}`);
    expect(prompt).toContain("Do not return a short post when the target is longer.");
    const expressivePrompt = buildSystemPrompt({ ...profile, emojiLevel: "expressive", hashtagLevel: "expressive" } as never, []);
    expect(expressivePrompt).toContain("Include exactly 2 emojis per post");
    expect(expressivePrompt).toContain("End every post with exactly 2 relevant hashtags");
    const shortPrompt = buildSystemPrompt({ ...profile, postLength: 80 } as never, []);
    expect(shortPrompt).toContain("should land close to 80 characters");
    expect(shortPrompt).toContain("68–92");
  });

  it("prefers AI candidates inside the requested length range without dropping valid posts", async () => {
    const ai = createAiService({ provider: "openai", apiKey: "sk-test", model: "gpt-test", baseUrl: "https://api.openai.com/v1", isDemo: false });
    const posts = [
      { text: "y".repeat(120), topic: "Long", angle: "Too long" },
      { text: "Short one.", topic: "Short", angle: "Too short" },
      { text: "x".repeat(60), topic: "Just right", angle: "In range" },
    ];
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: JSON.stringify({ posts }) } }] }));
    const result = await ai.generate(
      { ...profile, postLength: 60 },
      { recentPosts: [], count: 3, fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(result.map((post) => post.text)).toEqual(["x".repeat(60), "y".repeat(120), "Short one."]);
    expect(result[0].topic).toBe("Just right");
  });

  it("parses JSON from code fences and alternate keys", () => {
    const fenced = "Sure!\n\n```json\n" + JSON.stringify({ posts: [{ text: "Hello there", topic: "t", angle: "a" }] }) + "\n```";
    expect(parseAiPosts(fenced)).toEqual([{ text: "Hello there", topic: "t", angle: "a" }]);
    expect(parseAiPosts(JSON.stringify([{ text: "Array post" }]))).toEqual([{ text: "Array post", topic: "", angle: "" }]);
    expect(() => parseAiPosts("not json at all")).toThrow();
  });

  it("calls an OpenAI-compatible provider and filters invalid posts", async () => {
    const ai = createAiService({ provider: "openai", apiKey: "sk-test", model: "gpt-test", baseUrl: "https://api.openai.com/v1", isDemo: false });
    const validPosts = [
      { text: "\"A valid post about building reliable agent workflows for teams.\"", topic: "Agents", angle: "Reliability" },
      { text: "x".repeat(400), topic: "Long", angle: "Invalid" },
      { text: "A second valid post that asks whether small models are quietly winning.", topic: "Models", angle: "Small models" },
    ];
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: JSON.stringify({ posts: validPosts }) } }] }),
    );
    const result = await ai.generate(profile, { recentPosts: ["old post"], fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result).toHaveLength(2);
    expect(result[0].text).toContain("agent workflows");
    expect(result[0].topic).toBe("Agents");
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe("https://api.openai.com/v1/chat/completions");
    expect((call[1].headers as Record<string, string>).authorization).toBe("Bearer sk-test");
    const body = JSON.parse(String(call[1].body));
    expect(body.model).toBe("gpt-test");
    expect(body.messages[0].content).toContain("AI & Technology");
    expect(body.messages[1].content).toContain("old post");
  });

  it("supports Anthropic and Gemini response shapes", async () => {
    const anthropic = createAiService({ provider: "anthropic", apiKey: "ak", model: "claude-test", baseUrl: "https://api.anthropic.com", isDemo: false });
    const fetchAnthropic = vi.fn(async () =>
      jsonResponse({ content: [{ type: "text", text: JSON.stringify({ posts: [{ text: "Anthropic wrote this concise, specific observation about AI agents.", topic: "Agents", angle: "Test" }] }) }] }),
    );
    const a = await anthropic.generate(profile, { recentPosts: [], fetchImpl: fetchAnthropic as unknown as typeof fetch });
    expect(a[0].text).toContain("Anthropic wrote");
    const aCall = fetchAnthropic.mock.calls[0] as unknown as [string, RequestInit];
    expect((aCall[1].headers as Record<string, string>)["x-api-key"]).toBe("ak");
    expect(aCall[0]).toBe("https://api.anthropic.com/v1/messages");

    const gemini = createAiService({ provider: "gemini", apiKey: "gk", model: "gemini-test", baseUrl: "https://generativelanguage.googleapis.com", isDemo: false });
    const fetchGemini = vi.fn(async () =>
      jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify({ posts: [{ text: "Gemini wrote this concise, specific observation about AI agents.", topic: "Agents", angle: "Test" }] }) }] } }] }),
    );
    const g = await gemini.generate(profile, { recentPosts: [], fetchImpl: fetchGemini as unknown as typeof fetch });
    expect(g[0].text).toContain("Gemini wrote");
    expect(String((fetchGemini.mock.calls[0] as unknown as [string])[0])).toContain("gemini-test:generateContent");
  });

  it("maps provider errors and rate limits to friendly AIError codes", async () => {
    const ai = createAiService({ provider: "openai", apiKey: "sk-test", model: "gpt-test", baseUrl: "https://api.openai.com/v1", isDemo: false });
    const limited = vi.fn(async () => jsonResponse({ error: { message: "rate limited" } }, 429));
    await expect(ai.generate(profile, { recentPosts: [], fetchImpl: limited as unknown as typeof fetch })).rejects.toMatchObject({ code: "AI_RATE_LIMITED" });
    const unauthorized = vi.fn(async () => jsonResponse({ error: { message: "bad key" } }, 401));
    await expect(ai.generate(profile, { recentPosts: [], fetchImpl: unauthorized as unknown as typeof fetch })).rejects.toMatchObject({ code: "AI_AUTH" });
    const network = vi.fn(async () => { throw new TypeError("fetch failed"); });
    await expect(ai.generate(profile, { recentPosts: [], fetchImpl: network as unknown as typeof fetch })).rejects.toBeInstanceOf(AIError);
  });

  it("rotates through the demo bank without repeats and eventually exhausts it", async () => {
    const ai = createAiService({ provider: "demo", apiKey: "", model: "demo", baseUrl: "", isDemo: true });
    const seen: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const result = await ai.generate(profile, { recentPosts: seen, count: 1, now: new Date(1700000000000 + i * 1000) });
      expect(result).toHaveLength(1);
      expect(seen).not.toContain(result[0].text);
      expect(validateTweetContent(result[0].text).ok).toBe(true);
      seen.push(result[0].text);
    }
    await expect(ai.generate(profile, { recentPosts: seen, count: 1 })).rejects.toMatchObject({ code: "DEMO_EXHAUSTED" });
  });

  it("applies emoji, hashtag, voice and length settings in demo mode", async () => {
    const ai = createAiService({ provider: "demo", apiKey: "", model: "demo", baseUrl: "", isDemo: true });
    const now = new Date(1700000000000);
    const expressive: GenerationProfile = {
      ...profile,
      tone: "Witty",
      personality: "Storyteller",
      style: "Conversational",
      emojiLevel: "expressive",
      hashtagLevel: "expressive",
      intensity: 5,
      postLength: 260,
    };
    const [long] = await ai.generate(expressive, { recentPosts: [], count: 1, now });
    expect(getTweetLength(long.text)).toBeGreaterThanOrEqual(221);
    expect(getTweetLength(long.text)).toBeLessThanOrEqual(264);
    expect(countWords(long.text)).toBeGreaterThan(30);
    expect(long.text).toMatch(/Plot twist:|Funny how that works:|A shocking development/);
    expect(long.text).toMatch(/Picture the team|Every version starts|A small choice quietly/);
    expect(long.text.match(/#[A-Za-z0-9]+/g)).toEqual(["#AIAgents", "#LLMs"]);
    expect(long.text.match(/\p{Extended_Pictographic}/gu)).toHaveLength(2);

    const [direct] = await ai.generate(
      { ...profile, tone: "Direct", personality: "Operator", emojiLevel: "none", hashtagLevel: "none", postLength: 200 },
      { recentPosts: [], count: 1, now },
    );
    expect(direct.text).not.toBe(long.text);
    expect(direct.text).toMatch(/Straight to the point:|No filler:|The short version:/);
    expect(direct.text).toMatch(/In practice, the process tells the truth|Operators watch the constraint|What works beats/);
    expect(direct.text).not.toMatch(/#[A-Za-z0-9]+/);
    expect(direct.text).not.toMatch(/\p{Extended_Pictographic}/u);

    const [short] = await ai.generate({ ...profile, postLength: 80, emojiLevel: "none" }, { recentPosts: [], count: 1, now });
    expect(getTweetLength(short.text)).toBeGreaterThanOrEqual(68);
    expect(getTweetLength(short.text)).toBeLessThanOrEqual(92);
  });
});

describe("X OAuth and API client", () => {
  it("creates a PKCE pair and a correctly encoded authorize URL", () => {
    const { verifier, challenge } = createPkcePair();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).toBe(createHash("sha256").update(verifier).digest("base64url"));
    const url = new URL(buildXAuthorizeUrl({ clientId: "cid", redirectUri: "https://app.example/api/x/callback", state: "st", codeVerifier: verifier }));
    expect(url.origin + url.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("cid");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.example/api/x/callback");
    expect(url.searchParams.get("scope")).toBe("tweet.read tweet.write users.read offline.access");
    expect(url.searchParams.get("code_challenge")).toBe(challenge);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBe("st");
  });

  it("exchanges an authorization code with Basic auth for confidential clients", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ access_token: "at", refresh_token: "rt", expires_in: 7200, scope: "tweet.read tweet.write", token_type: "bearer" }));
    const token = await exchangeXCode({ clientId: "cid", clientSecret: "sec", redirectUri: "https://app.example/cb", code: "code1", codeVerifier: "ver", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(token.accessToken).toBe("at");
    expect(token.refreshToken).toBe("rt");
    expect(token.expiresIn).toBe(7200);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.x.com/2/oauth2/token");
    expect((init.headers as Record<string, string>).authorization).toBe("Basic " + Buffer.from("cid:sec").toString("base64"));
    const body = new URLSearchParams(String(init.body));
    expect(body.get("grant_type")).toBe("authorization_code");
    expect(body.get("code_verifier")).toBe("ver");
    expect(body.get("redirect_uri")).toBe("https://app.example/cb");
  });

  it("includes client_id for public clients and refreshes tokens", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ access_token: "new-at", refresh_token: "new-rt", expires_in: 3600, token_type: "bearer" }));
    const token = await refreshXToken({ clientId: "cid", refreshToken: "old-rt", fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(token.accessToken).toBe("new-at");
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
    const body = new URLSearchParams(String(init.body));
    expect(body.get("grant_type")).toBe("refresh_token");
    expect(body.get("client_id")).toBe("cid");
    expect(body.get("refresh_token")).toBe("old-rt");
  });

  it("fetches the authenticated user", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: { id: "42", name: "Ada", username: "ada", profile_image_url: "https://pbs.twimg.com/a.jpg" } }));
    const me = await fetchXMe("token", { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(me).toEqual({ id: "42", name: "Ada", username: "ada", profileImageUrl: "https://pbs.twimg.com/a.jpg" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/2/users/me");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer token");
  });

  it("publishes a post and parses the returned id", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: { id: "9001", text: "hello" } }, 201));
    const result = await createXPost("token", "hello", { fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(result).toEqual({ id: "9001", text: "hello" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.x.com/2/tweets");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ text: "hello" });
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer token");
  });

  it("classifies 429, 401, 403, 400, 5xx and network failures correctly", async () => {
    const make = (status: number, body: unknown, headers: Record<string, string> = {}) =>
      vi.fn(async () => jsonResponse(body, status, headers)) as unknown as typeof fetch;

    await expect(createXPost("t", "hello", { fetchImpl: make(429, { detail: "Too Many Requests" }, { "retry-after": "45" }) })).rejects.toMatchObject({ kind: "rate_limit", uncertain: false });
    try {
      await createXPost("t", "hello", { fetchImpl: make(429, {}, { "retry-after": "45" }) });
    } catch (error) {
      expect(error).toBeInstanceOf(XApiError);
      expect((error as XApiError).retryAfterMs).toBeGreaterThanOrEqual(30_000);
    }
    await expect(createXPost("t", "hello", { fetchImpl: make(401, { title: "Unauthorized" }) })).rejects.toMatchObject({ kind: "auth", uncertain: false });
    await expect(createXPost("t", "hello", { fetchImpl: make(403, { detail: "You are not allowed to create a Tweet with duplicate content." }) })).rejects.toMatchObject({ kind: "client", uncertain: false });
    await expect(createXPost("t", "hello", { fetchImpl: make(400, { detail: "Invalid text" }) })).rejects.toMatchObject({ kind: "client", code: "X_INVALID_POST" });
    await expect(createXPost("t", "hello", { fetchImpl: make(503, { title: "Service Unavailable" }) })).rejects.toMatchObject({ kind: "server", uncertain: true });
    const network = vi.fn(async () => { throw new TypeError("socket hang up"); }) as unknown as typeof fetch;
    await expect(createXPost("t", "hello", { fetchImpl: network })).rejects.toMatchObject({ kind: "network", uncertain: true, code: "X_NETWORK_UNCERTAIN" });
  });
});
