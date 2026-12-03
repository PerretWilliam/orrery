import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { log } from "@/lib/logger";
import * as schema from "./schema";

export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString });
  // An idle client that loses its connection (Postgres restart, shutdown) emits "error" on the pool; unhandled, that crashes the process.
  // The pool drops the client and the next query opens a new one.
  pool.on("error", (error: Error & { code?: string }) => log("warn", "idle database client lost", { code: error.code, message: error.message }));
  return { db: drizzle(pool, { schema }), pool };
}

export type Db = ReturnType<typeof createDb>["db"];
