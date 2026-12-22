#!/usr/bin/env node
import console from "node:console";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const MIGRATION_ADVISORY_LOCK_KEY = 7808001;

/**
 * Applies all pending SQL migrations from `migrationsDir` in lexicographical order.
 * Uses a PostgreSQL session advisory lock and a per-file transaction.
 *
 * @param {{ query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>, exec?: (sql: string) => Promise<unknown> }} client
 * @param {string} migrationsDir
 * @returns {Promise<{ applied: string[]; skipped: string[] }>}
 */
export async function runMigrations(client, migrationsDir) {
  const execMultiStatement = async (sql) => {
    if (typeof client.exec === "function") {
      await client.exec(sql);
      return;
    }
    await client.query(sql);
  };

  await client.query("SELECT pg_advisory_lock($1)", [
    MIGRATION_ADVISORY_LOCK_KEY,
  ]);

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const existingRes = await client.query(
      "SELECT version, checksum FROM schema_migrations ORDER BY version ASC"
    );
    const appliedMap = new Map(
      existingRes.rows.map((row) => [
        String(row.version),
        String(row.checksum),
      ])
    );

    const entries = await readdir(migrationsDir, { withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    const applied = [];
    const skipped = [];

    for (const fileName of files) {
      const fullPath = path.join(migrationsDir, fileName);
      const sql = await readFile(fullPath, "utf8");
      const checksum = createHash("sha256").update(sql, "utf8").digest("hex");

      const recordedChecksum = appliedMap.get(fileName);
      if (recordedChecksum) {
        if (recordedChecksum !== checksum) {
          throw new Error(
            `Checksum mismatch for already applied migration ${fileName}: expected ${recordedChecksum}, got ${checksum}`
          );
        }
        skipped.push(fileName);
        continue;
      }

      await client.query("BEGIN");
      try {
        await execMultiStatement(sql);
        await client.query(
          "INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)",
          [fileName, checksum]
        );
        await client.query("COMMIT");
        applied.push(fileName);
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      }
    }

    return { applied, skipped };
  } finally {
    await client
      .query("SELECT pg_advisory_unlock($1)", [MIGRATION_ADVISORY_LOCK_KEY])
      .catch(() => {});
  }
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    console.error("[db:migrate] DATABASE_URL is not set");
    process.exit(1);
  }

  const rootDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    ".."
  );
  const migrationsDir = path.join(rootDir, "db", "migrations");

  const client = new pg.Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 5000,
  });

  await client.connect();
  try {
    const { applied, skipped } = await runMigrations(client, migrationsDir);
    console.info(
      JSON.stringify({
        scope: "db:migrate",
        appliedCount: applied.length,
        applied,
        skippedCount: skipped.length,
      })
    );
  } finally {
    await client.end();
  }
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((err) => {
    console.error(
      JSON.stringify({
        scope: "db:migrate",
        error: err instanceof Error ? err.message : String(err),
      })
    );
    process.exit(1);
  });
}
