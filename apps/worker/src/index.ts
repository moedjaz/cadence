import { hostname } from "node:os";
import { openDb } from "@cadence/db";
import { createAiService, loadConfig, loadEnvFiles, runTick, startWorkerLoop } from "@cadence/core";

loadEnvFiles();
const config = loadConfig();
const handle = await openDb({ url: config.databaseUrl, pglitePath: config.pglitePath });
const ai = createAiService(config.ai);
const workerId = `${hostname()}-${process.pid}`;

if (!config.databaseUrl) {
  console.warn("[cadence] Worker is using local PGlite. Run the worker in production only with DATABASE_URL=postgres://… and EMBED_WORKER=false on the API.");
}

let lastSummary = "";
let tickCount = 0;
const loop = startWorkerLoop(
  async () => {
    const summary = await runTick(handle.db, { config, ai, workerId });
    tickCount += 1;
    const serialized = JSON.stringify(summary);
    if (serialized !== lastSummary && (summary.generated || summary.published || summary.failed || summary.retried)) {
      console.log(`[cadence-worker] tick #${tickCount}: ${serialized}`);
      lastSummary = serialized;
    }
  },
  config.workerIntervalMs,
  {
    initialDelayMs: 200,
    onError: (error) => console.error("[cadence-worker] Tick failed:", error),
  },
);

console.log(`[cadence-worker] Started as ${workerId} (tick every ${Math.round(config.workerIntervalMs / 1000)}s, AI: ${config.ai.provider})`);

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[cadence-worker] ${signal} received, shutting down…`);
  loop.stop();
  await handle.close().catch(() => undefined);
  setTimeout(() => process.exit(0), 150).unref();
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
