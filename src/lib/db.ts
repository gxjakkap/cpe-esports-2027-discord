import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { env } from "../env.js";

export function createDb(dbPath: string): Database {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  return new Database(dbPath, { create: true });
}

let db: Database | undefined;

export function getDb(): Database {
  db ??= createDb(env.DISCORD_DB_PATH);
  return db;
}

// ponytail: no vitest coverage here: vitest runs under Node, and `bun:sqlite`
// only resolves under Bun. Self-check instead:
// `SKIP_ENV_VALIDATION=true bun run src/lib/db.ts`. Drizzle replaces this in #4.
if (import.meta.main) {
  const { existsSync, rmSync } = await import("node:fs");

  const memDb = createDb(":memory:");
  const row = memDb.query<{ value: number }, []>("select 1 as value").get();
  if (row?.value !== 1) {
    throw new Error(`expected query to return value 1, got ${row?.value}`);
  }
  memDb.close();

  const filePath = path.join(import.meta.dirname, ".self-check.sqlite");
  const fileDb = createDb(filePath);
  fileDb.close();
  if (!existsSync(filePath)) {
    throw new Error(`expected createDb to create a file at ${filePath}`);
  }
  rmSync(filePath);

  console.log("db self-check passed");
}
