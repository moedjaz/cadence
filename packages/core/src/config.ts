import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { parseEncryptionKey } from "./crypto";

export type AiProviderName = "demo" | "openai" | "openrouter" | "anthropic" | "gemini" | "custom";

export interface AiConfig {
  provider: AiProviderName;
  apiKey: string;
  model: string;
  baseUrl: string;
  isDemo: boolean;
}

export interface XConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  apiBaseUrl: string;
  configured: boolean;
}

export interface AppConfig {
  nodeEnv: string;
  isProd: boolean;
  appUrl: string;
  webOrigin: string;
  apiPublicUrl: string;
  port: number;
  databaseUrl?: string;
  pglitePath: string;
  tokenKey: string;
  ai: AiConfig;
  aiUserBaseUrl: string;
  x: XConfig;
  demoEnabled: boolean;
  embedWorker: boolean;
  workerIntervalMs: number;
  cronSecret: string;
}

const stripSlash = (value: string) => value.replace(/\/+$/, "");

export const AI_DEFAULT_MODELS: Record<Exclude<AiProviderName, "demo" | "custom">, string> = {
  openai: "gpt-4.1-mini",
  openrouter: "openai/gpt-4.1-mini",
  anthropic: "claude-sonnet-4-5",
  gemini: "gemini-2.5-flash",
};

export const AI_DEFAULT_BASE_URLS: Record<Exclude<AiProviderName, "demo" | "custom">, string> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  anthropic: "https://api.anthropic.com",
  gemini: "https://generativelanguage.googleapis.com",
};

export function loadEnvFiles(): void {
  if (typeof process.loadEnvFile !== "function") return;
  const candidates = [
    resolve(process.cwd(), "../../.env"),
    resolve(process.cwd(), "../../.env.local"),
    resolve(process.cwd(), ".env"),
    resolve(process.cwd(), ".env.local"),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    try {
      process.loadEnvFile(file);
    } catch {
      // Ignore malformed optional env files; required vars are validated below.
    }
  }
}

function resolveAi(env: NodeJS.ProcessEnv, isProd: boolean): AiConfig {
  const apiKey = (env.AI_API_KEY ?? "").trim();
  const rawProvider = (env.AI_PROVIDER ?? "").trim().toLowerCase();
  const provider = (rawProvider || (apiKey ? "openai" : "demo")) as AiProviderName;
  const allowed: AiProviderName[] = ["demo", "openai", "openrouter", "anthropic", "gemini", "custom"];
  if (!allowed.includes(provider)) {
    throw new Error(`Unsupported AI_PROVIDER "${provider}". Use demo, openai, openrouter, anthropic, gemini or custom.`);
  }
  if (provider !== "demo" && !apiKey) {
    throw new Error(`AI_PROVIDER=${provider} requires AI_API_KEY to be set.`);
  }
  const defaultModels: Record<Exclude<AiProviderName, "demo">, string> = { ...AI_DEFAULT_MODELS, custom: "" };
  const defaultBases: Record<Exclude<AiProviderName, "demo">, string> = { ...AI_DEFAULT_BASE_URLS, custom: "" };
  const model = (env.AI_MODEL ?? "").trim() || (provider === "demo" ? "demo" : defaultModels[provider]);
  const baseUrl = stripSlash((env.AI_BASE_URL ?? "").trim() || (provider === "demo" ? "" : defaultBases[provider]));
  if (provider === "custom" && !baseUrl) {
    throw new Error("AI_PROVIDER=custom requires AI_BASE_URL (for example https://api.groq.com/openai/v1).");
  }
  if (provider !== "demo" && !model) {
    throw new Error(`AI_PROVIDER=${provider} requires AI_MODEL.`);
  }
  if (provider === "demo" && isProd) {
    // Demo generation is allowed in production only when explicitly chosen.
    // The dashboard labels it clearly so operators never mistake it for a live model.
    console.warn("[cadence] AI_PROVIDER=demo in production — posts use the built-in demo generator.");
  }
  return { provider, apiKey, model, baseUrl, isDemo: provider === "demo" };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProd = env.NODE_ENV === "production";
  const port = Number(env.PORT ?? 8787) || 8787;
  const hostingUrl = env.RENDER_EXTERNAL_URL?.trim() || (env.RAILWAY_PUBLIC_DOMAIN?.trim() ? `https://${env.RAILWAY_PUBLIC_DOMAIN.trim()}` : "");
  const appUrl = stripSlash((env.APP_URL?.trim() || hostingUrl || (isProd ? "http://localhost:8787" : "http://localhost:5173")).trim());
  const webOrigin = stripSlash((env.WEB_ORIGIN?.trim() || appUrl).trim());
  const apiPublicUrl = stripSlash((env.API_PUBLIC_URL?.trim() || (isProd ? appUrl : `http://localhost:${port}`)).trim());
  const demoEnabled = env.ENABLE_DEMO !== undefined ? env.ENABLE_DEMO === "true" : !isProd;
  const embedWorker = env.EMBED_WORKER !== undefined ? env.EMBED_WORKER === "true" : !env.DATABASE_URL;

  let tokenKey = (env.TOKEN_ENCRYPTION_KEY ?? "").trim();
  if (!tokenKey) {
    if (isProd) {
      throw new Error("TOKEN_ENCRYPTION_KEY is required in production.");
    }
    tokenKey = createHash("sha256").update("cadence-local-development-key-only").digest("hex");
  } else {
    try {
      parseEncryptionKey(tokenKey);
    } catch {
      throw new Error("TOKEN_ENCRYPTION_KEY must be a 32-byte key encoded as 64 hex characters or base64. Generate one with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"");
    }
  }

  const clientId = (env.X_CLIENT_ID ?? "").trim();
  const clientSecret = (env.X_CLIENT_SECRET ?? "").trim();
  const redirectUri =
    (env.X_REDIRECT_URI ?? "").trim() || `${apiPublicUrl}/api/x/callback`;
  const x: XConfig = {
    clientId,
    clientSecret,
    redirectUri,
    apiBaseUrl: stripSlash((env.X_API_BASE_URL ?? "https://api.x.com").trim()),
    configured: Boolean(clientId),
  };

  return {
    nodeEnv: env.NODE_ENV ?? "development",
    isProd,
    appUrl,
    webOrigin,
    apiPublicUrl,
    port,
    databaseUrl: (env.DATABASE_URL ?? "").trim() || undefined,
    pglitePath: (env.PGLITE_PATH ?? "").trim() || (isProd ? "./data/pglite" : "./data/pglite"),
    tokenKey,
    ai: resolveAi(env, isProd),
    aiUserBaseUrl: stripSlash((env.AI_USER_BASE_URL ?? "").trim()),
    x,
    demoEnabled,
    embedWorker,
    workerIntervalMs: Math.max(2000, Number(env.WORKER_INTERVAL_MS ?? 10000) || 10000),
    cronSecret: (env.CRON_SECRET ?? "").trim(),
  };
}

export function publicConfig(config: AppConfig) {
  return {
    demoEnabled: config.demoEnabled,
    xConfigured: config.x.configured,
    xSimulationAvailable: config.demoEnabled,
    aiProvider: config.ai.provider,
    aiModel: config.ai.isDemo ? null : config.ai.model,
    aiIsDemo: config.ai.isDemo,
  };
}
