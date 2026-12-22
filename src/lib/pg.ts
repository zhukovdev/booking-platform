import { Pool, QueryResult, QueryResultRow } from "pg";

if (typeof window !== "undefined") {
  throw new Error("src/lib/pg.ts must only be imported on the server");
}

export interface PgQueryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<Pick<QueryResult<R>, "rows" | "rowCount">>;
}

export interface PgDriver extends PgQueryable {
  withTransaction<T>(fn: (tx: PgQueryable) => Promise<T>): Promise<T>;
}

interface CachedPoolEntry {
  url: string;
  pool: Pool;
}

declare global {
  var __bkgPgPoolCache: CachedPoolEntry | undefined;
}

let prodPoolCache: CachedPoolEntry | null = null;
let testDriverOverride: PgDriver | null = null;

export function getDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  return raw && raw.length > 0 ? raw : null;
}

export function isDatabaseConfigured(): boolean {
  return testDriverOverride !== null || getDatabaseUrl() !== null;
}

/**
 * Injects an in-process PostgreSQL driver (e.g. PGlite in Vitest) for deterministic integration tests.
 */
export function setPgDriverForTests(driver: PgDriver | null): void {
  testDriverOverride = driver;
}

function getOrCreatePool(): Pool {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL environment variable is not configured");
  }

  const existing =
    process.env.NODE_ENV === "production"
      ? prodPoolCache
      : (globalThis.__bkgPgPoolCache ?? null);

  if (existing && existing.url === url) {
    return existing.pool;
  }

  if (existing && existing.url !== url) {
    void existing.pool.end().catch(() => {});
  }

  const pool = new Pool({
    connectionString: url,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 10_000,
  });

  pool.on("error", (err) => {
    console.error(
      JSON.stringify({
        scope: "pg.pool.idleError",
        message: err instanceof Error ? err.message : "Unexpected idle client error",
      })
    );
  });

  const entry: CachedPoolEntry = { url, pool };
  if (process.env.NODE_ENV === "production") {
    prodPoolCache = entry;
  } else {
    globalThis.__bkgPgPoolCache = entry;
  }

  return pool;
}

export async function pgQuery<R extends QueryResultRow = QueryResultRow>(
  text: string,
  values?: unknown[]
): Promise<Pick<QueryResult<R>, "rows" | "rowCount">> {
  if (testDriverOverride) {
    return testDriverOverride.query<R>(text, values);
  }
  const pool = getOrCreatePool();
  return pool.query<R>(text, values);
}

export async function withPgTransaction<T>(
  fn: (tx: PgQueryable) => Promise<T>
): Promise<T> {
  if (testDriverOverride) {
    return testDriverOverride.withTransaction(fn);
  }

  const pool = getOrCreatePool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
