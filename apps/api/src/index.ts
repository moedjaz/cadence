import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { openDb } from "@cadence/db";
import { createAiService, loadConfig, loadEnvFiles, runTick, startWorkerLoop } from "@cadence/core";
import { createApp } from "./app";

loadEnvFiles();
const config = loadConfig();
const handle = await openDb({ url: config.databaseUrl, pglitePath: config.pglitePath });
const ai = createAiService(config.ai);
const workerId = `${hostname()}-${process.pid}`;

const staticCandidates = process.env.WEB_DIST_DIR
  ? [resolve(process.cwd(), process.env.WEB_DIST_DIR)]
  : [
      resolve(process.cwd(), "../web/dist"),
      resolve(process.cwd(), "apps/web/dist"),
      resolve(process.cwd(), "../../apps/web/dist"),
    ];
const staticDir = staticCandidates.find((dir) => existsSync(resolve(dir, "index.html")));
if (process.env.WEB_DIST_DIR && !staticDir) {
  console.warn(`[cadence] WEB_DIST_DIR="${process.env.WEB_DIST_DIR}" has no index.html — static web app will not be served.`);
}

const app = createApp({ db: handle.db, config, ai, staticDir });

let worker: ReturnType<typeof startWorkerLoop> | null = null;
if (config.embedWorker) {
  worker = startWorkerLoop(
    async () => {
      await runTick(handle.db, { config, ai, workerId });
    },
    config.workerIntervalMs,
    { initialDelayMs: 800 },
  );
  console.log(`[cadence] Embedded scheduler started (tick every ${Math.round(config.workerIntervalMs / 1000)}s).`);
} else {
  console.log("[cadence] Embedded scheduler disabled — run `npm run worker` as a separate process.");
}

const host = process.env.HOST ?? "127.0.0.1";
const server = serve(
  {
    fetch: app.fetch,
    port: config.port,
    hostname: host,
  },
  (info) => {
    console.log(`[cadence] API listening on http://${host}:${info.port}`);
    console.log(`[cadence] Database: ${handle.kind === "postgres" ? "PostgreSQL" : "PGlite (local file)"}`);
    console.log(`[cadence] AI provider: ${config.ai.provider}${config.ai.isDemo ? " (demo generator)" : ` / ${config.ai.model}`}`);
    console.log(`[cadence] X API: ${config.x.configured ? "configured" : "not configured (simulated X " + (config.demoEnabled ? "available" : "disabled") + ")"}`);
    if (staticDir) {
      console.log(`[cadence] Serving built web app from ${staticDir}`);
    }
  },
);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[cadence] ${signal} received, shutting down…`);
  worker?.stop();
  server.close();
  await handle.close().catch(() => undefined);
  setTimeout(() => process.exit(0), 200).unref();
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
