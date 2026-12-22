import type { AiConfig } from "../config";
import type { SettingsData } from "../options";
import { DEFAULT_POST_LENGTH, postLengthRange } from "../options";
import { validateTweetContent } from "../text";
import { pickDemoCandidates, type GeneratedPost } from "./demo";
import { buildSystemPrompt, buildUserPrompt, parseAiPosts } from "./prompts";

export type GenerationProfile = Pick<
  SettingsData,
  | "niche"
  | "customNiche"
  | "keywords"
  | "audience"
  | "tone"
  | "style"
  | "personality"
  | "intensity"
  | "language"
  | "emojiLevel"
  | "hashtagLevel"
  | "customInstructions"
  | "postLength"
>;

export class AIError extends Error {
  code: string;
  status?: number;
  detail?: string;
  constructor(message: string, code = "AI_ERROR", options: { status?: number; detail?: string } = {}) {
    super(message);
    this.name = "AIError";
    this.code = code;
    this.status = options.status;
    this.detail = options.detail;
  }
}

export interface GenerateOptions {
  recentPosts: string[];
  count?: number;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export interface AiService {
  provider: AiConfig["provider"];
  isDemo: boolean;
  model: string;
  generate(profile: GenerationProfile, options: GenerateOptions): Promise<GeneratedPost[]>;
}

function stripWrappingQuotes(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    const inner = trimmed.slice(1, -1);
    if (!inner.includes('"')) return inner.trim();
  }
  return trimmed;
}

async function safeErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    return text.replace(/\s+/g, " ").slice(0, 300);
  } catch {
    return "";
  }
}

async function callOpenAiCompatible(
  config: AiConfig,
  system: string,
  user: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  const url = `${config.baseUrl}/chat/completions`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
        ...(config.provider === "openrouter" ? { "x-title": "Cadence" } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.9,
        max_tokens: 1200,
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    throw new AIError("Couldn't reach the AI provider. Check the connection and try again.", "AI_NETWORK", {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  if (!response.ok) {
    const detail = await safeErrorDetail(response);
    if (response.status === 429) {
      throw new AIError("The AI provider is rate-limiting requests right now. Try again in a minute.", "AI_RATE_LIMITED", { status: 429, detail });
    }
    if (response.status === 401 || response.status === 403) {
      throw new AIError("The AI provider rejected the API key. Check AI_API_KEY on the server.", "AI_AUTH", { status: response.status, detail });
    }
    throw new AIError("The AI provider couldn't complete the request. Please try again.", "AI_PROVIDER_ERROR", { status: response.status, detail });
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
  }
  throw new AIError("The AI provider returned an empty response. Please try again.", "AI_EMPTY");
}

async function callAnthropic(
  config: AiConfig,
  system: string,
  user: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  const url = `${config.baseUrl}/v1/messages`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": config.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 1200,
        temperature: 0.9,
        system,
        messages: [{ role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    throw new AIError("Couldn't reach the AI provider. Check the connection and try again.", "AI_NETWORK", {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  if (!response.ok) {
    const detail = await safeErrorDetail(response);
    if (response.status === 429) {
      throw new AIError("The AI provider is rate-limiting requests right now. Try again in a minute.", "AI_RATE_LIMITED", { status: 429, detail });
    }
    if (response.status === 401 || response.status === 403) {
      throw new AIError("The AI provider rejected the API key. Check AI_API_KEY on the server.", "AI_AUTH", { status: response.status, detail });
    }
    throw new AIError("The AI provider couldn't complete the request. Please try again.", "AI_PROVIDER_ERROR", { status: response.status, detail });
  }
  const data = (await response.json()) as { content?: Array<{ type?: string; text?: string }> };
  const text = (data.content ?? []).filter((part) => part?.type === "text").map((part) => part.text ?? "").join("");
  if (!text) throw new AIError("The AI provider returned an empty response. Please try again.", "AI_EMPTY");
  return text;
}

async function callGemini(
  config: AiConfig,
  system: string,
  user: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  const url = `${config.baseUrl}/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.9, maxOutputTokens: 1200, responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (error) {
    throw new AIError("Couldn't reach the AI provider. Check the connection and try again.", "AI_NETWORK", {
      detail: error instanceof Error ? error.message : String(error),
    });
  }
  if (!response.ok) {
    const detail = await safeErrorDetail(response);
    if (response.status === 429) {
      throw new AIError("The AI provider is rate-limiting requests right now. Try again in a minute.", "AI_RATE_LIMITED", { status: 429, detail });
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new AIError("The AI provider rejected the request. Check AI_API_KEY and AI_MODEL on the server.", "AI_AUTH", { status: response.status, detail });
    }
    throw new AIError("The AI provider couldn't complete the request. Please try again.", "AI_PROVIDER_ERROR", { status: response.status, detail });
  }
  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? "").join("");
  if (!text) throw new AIError("The AI provider returned an empty response. Please try again.", "AI_EMPTY");
  return text;
}

export function createAiService(config: AiConfig): AiService {
  return {
    provider: config.provider,
    isDemo: config.isDemo,
    model: config.model,
    async generate(profile, options) {
      const count = options.count ?? 3;
      if (config.isDemo) {
        const seedBase = options.now ? options.now.getTime() : Date.now();
        const picked = pickDemoCandidates(
          profile,
          options.recentPosts,
          count,
          seedBase + options.recentPosts.length * 7919,
        );
        if (picked.length === 0) {
          throw new AIError(
            "The demo generator has used every draft for this niche. Add an AI provider key to keep generating fresh posts.",
            "DEMO_EXHAUSTED",
          );
        }
        return picked;
      }

      const fetchImpl = options.fetchImpl ?? fetch;
      const system = buildSystemPrompt(profile as SettingsData, options.recentPosts);
      const user = buildUserPrompt(profile as SettingsData, options.recentPosts, count);
      let raw: string;
      if (config.provider === "anthropic") {
        raw = await callAnthropic(config, system, user, fetchImpl);
      } else if (config.provider === "gemini") {
        raw = await callGemini(config, system, user, fetchImpl);
      } else {
        raw = await callOpenAiCompatible(config, system, user, fetchImpl);
      }

      let parsed: Array<{ text: string; topic: string; angle: string }>;
      try {
        parsed = parseAiPosts(raw);
      } catch (error) {
        throw new AIError("The AI returned an unexpected format. Please try again.", "AI_BAD_FORMAT", {
          detail: error instanceof Error ? error.message : String(error),
        });
      }

      const range = postLengthRange(profile.postLength ?? DEFAULT_POST_LENGTH);
      const valid: Array<{ post: GeneratedPost; inRange: boolean }> = [];
      for (const post of parsed) {
        const validation = validateTweetContent(stripWrappingQuotes(post.text));
        if (!validation.ok) continue;
        const length = validation.length;
        valid.push({
          post: {
            text: validation.content,
            topic: post.topic.slice(0, 80),
            angle: post.angle.slice(0, 80),
          },
          inRange: length >= range.min && length <= range.max,
        });
      }
      if (valid.length === 0) {
        throw new AIError("The AI returned posts that were too long or empty. Please try again.", "AI_INVALID_OUTPUT");
      }
      return [...valid.filter((entry) => entry.inRange), ...valid.filter((entry) => !entry.inRange)]
        .slice(0, count)
        .map((entry) => entry.post);
    },
  };
}

export * from "./credentials";
export { parseAiPosts, buildSystemPrompt, buildUserPrompt } from "./prompts";
export { getDemoBank, pickDemoCandidates, DEMO_SEED_POSTS } from "./demo";
export type { GeneratedPost } from "./demo";
