import { describe, expect, it } from "vitest";
import { loadConfig, publicConfig } from "../src/config";

const KEY = "a".repeat(64);

describe("configuration", () => {
  it("uses local development defaults", () => {
    const config = loadConfig({});
    expect(config.isProd).toBe(false);
    expect(config.appUrl).toBe("http://localhost:5173");
    expect(config.apiPublicUrl).toBe("http://localhost:8787");
    expect(config.ai).toMatchObject({ provider: "demo", isDemo: true, model: "demo" });
    expect(config.x.configured).toBe(false);
    expect(config.demoEnabled).toBe(true);
    expect(config.embedWorker).toBe(true);
    expect(config.tokenKey).toHaveLength(64);
    expect(publicConfig(config)).toMatchObject({ demoEnabled: true, xConfigured: false, aiIsDemo: true });
  });

  it("requires a valid token encryption key in production", () => {
    expect(() => loadConfig({ NODE_ENV: "production" })).toThrow(/TOKEN_ENCRYPTION_KEY is required/);
    expect(() => loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: "replace-me-with-a-64-char-hex-secret" })).toThrow(/32-byte key/);
    expect(() => loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: "abc123" })).toThrow(/32-byte key/);
    expect(() => loadConfig({ NODE_ENV: "development", TOKEN_ENCRYPTION_KEY: "too-short" })).toThrow(/32-byte key/);
    expect(loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: KEY }).tokenKey).toBe(KEY);
    const base64Key = Buffer.alloc(32, 7).toString("base64");
    expect(loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: base64Key }).tokenKey).toBe(base64Key);
  });

  it("applies production defaults for demo, worker topology, and URLs", () => {
    const config = loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: KEY });
    expect(config.isProd).toBe(true);
    expect(config.demoEnabled).toBe(false);
    expect(config.embedWorker).toBe(true);
    expect(config.appUrl).toBe("http://localhost:8787");
    expect(config.webOrigin).toBe("http://localhost:8787");
    expect(config.apiPublicUrl).toBe("http://localhost:8787");
    expect(config.x.redirectUri).toBe("http://localhost:8787/api/x/callback");

    const withDb = loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: KEY, DATABASE_URL: "postgres://u:p@db:5432/cadence" });
    expect(withDb.embedWorker).toBe(false);
    expect(withDb.databaseUrl).toBe("postgres://u:p@db:5432/cadence");

    const embed = loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: KEY, DATABASE_URL: "postgres://u:p@db:5432/cadence", EMBED_WORKER: "true" });
    expect(embed.embedWorker).toBe(true);

    const demoExplicit = loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: KEY, ENABLE_DEMO: "true" });
    expect(demoExplicit.demoEnabled).toBe(true);
  });

  it("infers public URLs from hosting environment variables", () => {
    const render = loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: KEY, RENDER_EXTERNAL_URL: "https://cadence.onrender.com/" });
    expect(render.appUrl).toBe("https://cadence.onrender.com");
    expect(render.webOrigin).toBe("https://cadence.onrender.com");
    expect(render.apiPublicUrl).toBe("https://cadence.onrender.com");
    expect(render.x.redirectUri).toBe("https://cadence.onrender.com/api/x/callback");

    const railway = loadConfig({ NODE_ENV: "production", TOKEN_ENCRYPTION_KEY: KEY, RAILWAY_PUBLIC_DOMAIN: "cadence.up.railway.app" });
    expect(railway.appUrl).toBe("https://cadence.up.railway.app");
    expect(railway.apiPublicUrl).toBe("https://cadence.up.railway.app");

    const explicit = loadConfig({
      NODE_ENV: "production",
      TOKEN_ENCRYPTION_KEY: KEY,
      APP_URL: "https://app.example.com/",
      API_PUBLIC_URL: "https://api.example.com/",
      WEB_ORIGIN: "https://web.example.com/",
      RENDER_EXTERNAL_URL: "https://ignored.onrender.com",
      X_REDIRECT_URI: "https://api.example.com/api/x/callback",
    });
    expect(explicit.appUrl).toBe("https://app.example.com");
    expect(explicit.apiPublicUrl).toBe("https://api.example.com");
    expect(explicit.webOrigin).toBe("https://web.example.com");
    expect(explicit.x.redirectUri).toBe("https://api.example.com/api/x/callback");
  });

  it("validates AI provider configuration", () => {
    expect(() => loadConfig({ AI_PROVIDER: "mystery" })).toThrow(/Unsupported AI_PROVIDER/);
    expect(() => loadConfig({ AI_PROVIDER: "openai" })).toThrow(/requires AI_API_KEY/);
    expect(() => loadConfig({ AI_PROVIDER: "custom", AI_API_KEY: "k" })).toThrow(/requires AI_BASE_URL/);
    const openai = loadConfig({ AI_API_KEY: "sk-test" });
    expect(openai.ai).toMatchObject({ provider: "openai", model: "gpt-4.1-mini", baseUrl: "https://api.openai.com/v1", isDemo: false });
    const anthropic = loadConfig({ AI_PROVIDER: "anthropic", AI_API_KEY: "k", AI_MODEL: "claude-custom" });
    expect(anthropic.ai).toMatchObject({ provider: "anthropic", model: "claude-custom", baseUrl: "https://api.anthropic.com" });
    const custom = loadConfig({ AI_PROVIDER: "custom", AI_API_KEY: "k", AI_MODEL: "llama", AI_BASE_URL: "https://api.groq.com/openai/v1/" });
    expect(custom.ai.baseUrl).toBe("https://api.groq.com/openai/v1");
    expect(publicConfig(openai)).toMatchObject({ aiProvider: "openai", aiModel: "gpt-4.1-mini", aiIsDemo: false });
  });

  it("reads X credentials, worker interval bounds, and cron secret", () => {
    const config = loadConfig({
      X_CLIENT_ID: "cid",
      X_CLIENT_SECRET: "sec",
      WORKER_INTERVAL_MS: "100",
      CRON_SECRET: "cron",
    });
    expect(config.x).toMatchObject({ clientId: "cid", clientSecret: "sec", configured: true });
    expect(config.workerIntervalMs).toBe(2000);
    expect(config.cronSecret).toBe("cron");
  });
});
