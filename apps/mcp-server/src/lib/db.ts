import { Pool } from "pg";

/** Minimal surface the tools need — lets tests inject a fake. */
export interface Queryable {
  query<R = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: R[] }>;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

/**
 * Direct Postgres connection. Point these at a READ-ONLY role (see
 * supabase/readonly-role.sql): the MCP server never needs to write.
 * Every statement also gets a timeout as a second line of defense.
 */
export function createPool(): Pool {
  return new Pool({
    host: requireEnv("SUPABASE_DB_HOST"),
    port: Number(process.env.SUPABASE_DB_PORT ?? 6543),
    database: process.env.SUPABASE_DB_NAME ?? "postgres",
    user: requireEnv("SUPABASE_DB_USER"),
    password: requireEnv("SUPABASE_DB_PASS"),
    // Supabase requires TLS; a local/CI Postgres usually has none (SUPABASE_DB_SSL=false).
    ssl:
      process.env.SUPABASE_DB_SSL === "false"
        ? false
        : { rejectUnauthorized: false },
    statement_timeout: 5000,
  });
}
