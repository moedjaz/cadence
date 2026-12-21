import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { migrations } from "./migrations";

export type Db = PgDatabase<any, typeof schema>;
export type DbKind = "postgres" | "pglite";

export interface DbHandle {
  db: Db;
  kind: DbKind;
  close: () => Promise<void>;
}

export async function createDb(
  options: { url?: string; pglitePath?: string; poolMax?: number } = {},
): Promise<DbHandle> {
  const url = options.url ?? process.env.DATABASE_URL;
  if (url) {
    const client = postgres(url, {
      max: options.poolMax ?? Number(process.env.DB_POOL_MAX ?? 10),
      onnotice: () => {},
      connect_timeout: 15,
    });
    const db = drizzlePostgres(client, { schema }) as unknown as Db;
    return {
      db,
      kind: "postgres",
      close: async () => {
        await client.end({ timeout: 5 });
      },
    };
  }

  const dataDir = options.pglitePath ?? process.env.PGLITE_PATH ?? "./data/pglite";
  let client: PGlite;
  if (dataDir === "memory://" || dataDir === ":memory:") {
    client = new PGlite();
  } else {
    const abs = resolve(dataDir);
    mkdirSync(dirname(abs), { recursive: true });
    client = new PGlite(abs);
  }
  const db = drizzlePglite(client, { schema }) as unknown as Db;
  return {
    db,
    kind: "pglite",
    close: async () => {
      await client.close();
    },
  };
}

export function rowsOf<T = Record<string, unknown>>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === "object" && "rows" in result) {
    return ((result as { rows: T[] }).rows ?? []) as T[];
  }
  return [];
}

export async function migrateDb(db: Db, kind: DbKind = "pglite"): Promise<void> {
  const lockId = 739112;
  if (kind === "postgres") {
    await db.execute(sql`SELECT pg_advisory_lock(${lockId})`);
  }
  try {
    await db.execute(
      sql`CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
    );
    const appliedRows = rowsOf<{ id: string }>(
      await db.execute(sql`SELECT id FROM schema_migrations`),
    );
    const applied = new Set(appliedRows.map((row) => row.id));
    for (const migration of migrations) {
      if (applied.has(migration.id)) continue;
      await db.transaction(async (tx) => {
        for (const statement of migration.statements) {
          if (statement.trim()) {
            await tx.execute(sql.raw(statement));
          }
        }
        await tx.execute(
          sql`INSERT INTO schema_migrations (id) VALUES (${migration.id}) ON CONFLICT (id) DO NOTHING`,
        );
      });
    }
  } finally {
    if (kind === "postgres") {
      await db.execute(sql`SELECT pg_advisory_unlock(${lockId})`);
    }
  }
}

export async function openDb(
  options: { url?: string; pglitePath?: string; poolMax?: number } = {},
): Promise<DbHandle> {
  const handle = await createDb(options);
  await migrateDb(handle.db, handle.kind);
  return handle;
}
