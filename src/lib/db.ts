import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { env } from "../env.js";
import * as schema from "./schema.js";

export type Db = BunSQLiteDatabase<typeof schema> & { $client: Database };

// Resolved from this file, not the working directory, so it works however the bot is started.
const migrationsFolder = path.join(import.meta.dirname, "../../drizzle");

// Opens the file (creating it and its folder if missing) and applies any pending migration.
export function createDb(dbPath: string): Db {
  if (dbPath !== ":memory:") {
    mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const client = new Database(dbPath, { create: true });
  // SQLite enforces foreign keys (and so the cascades) only when this is on, per connection.
  client.run("PRAGMA foreign_keys = ON");
  const db = drizzle({ casing: "snake_case", client, schema });
  migrate(db, { migrationsFolder });
  return db;
}

let db: Db | undefined;

export function getDb(): Db {
  db ??= createDb(env.DISCORD_DB_PATH);
  return db;
}

// ponytail: no vitest coverage here: vitest runs under Node, and `bun:sqlite`
// only resolves under Bun. Self-check instead:
// `SKIP_ENV_VALIDATION=true bun run src/lib/db.ts`.
if (import.meta.main) {
  const { existsSync, readFileSync, rmSync } = await import("node:fs");
  const { count, eq } = await import("drizzle-orm");
  const s = schema;

  function expectThrows(label: string, fn: () => unknown) {
    try {
      fn();
    } catch {
      return;
    }
    throw new Error(`expected ${label} to be rejected`);
  }

  // A temp file migrates, then migrating it again is a no-op.
  const filePath = path.join(import.meta.dirname, ".self-check.sqlite");
  rmSync(filePath, { force: true });
  createDb(filePath).$client.close();
  if (!existsSync(filePath)) {
    throw new Error(`expected createDb to create a file at ${filePath}`);
  }
  const again = createDb(filePath);
  const applied = again.$client
    .query<{ n: number }, []>("select count(*) as n from __drizzle_migrations")
    .get();
  const journal = path.join(migrationsFolder, "meta/_journal.json");
  const expected = (JSON.parse(readFileSync(journal, "utf8")) as { entries: unknown[] }).entries
    .length;
  if (applied?.n !== expected) {
    throw new Error(
      `expected ${expected} applied migrations after migrating twice, got ${applied?.n}`,
    );
  }
  again.$client.close();
  rmSync(filePath);

  const mem = createDb(":memory:");
  const game = mem
    .insert(s.games)
    .values({
      emoji: "🔫",
      managerRoleId: "m1",
      name: "Valorant",
      roleId: "r1",
      roleOwned: true,
      slug: "val",
    })
    .returning()
    .get();
  const dept = mem
    .insert(s.departments)
    .values({ name: "เทคนิค", roleId: "r2", roleOwned: true, slug: "tech" })
    .returning()
    .get();
  const team = mem
    .insert(s.teams)
    .values({ gameId: game.id, name: "A", roleId: "r3", textChannelId: "c1", voiceChannelId: "c2" })
    .returning()
    .get();
  mem.insert(s.gameCategories).values({ categoryId: "cat1", gameId: game.id, position: 1 }).run();
  mem.insert(s.participants).values({ nickname: "กันต์", studentId: "67070501001" }).run();
  mem
    .insert(s.participantGames)
    .values({ gameId: game.id, studentId: "67070501001", teamId: team.id })
    .run();
  mem.insert(s.staff).values({ nickname: "บี", studentId: "67070501002" }).run();
  mem.insert(s.staffDepartments).values({ departmentId: dept.id, studentId: "67070501002" }).run();
  mem.insert(s.gameManagers).values({ gameId: game.id, studentId: "67070501002" }).run();
  mem.insert(s.links).values({ discordUserId: "u1", studentId: "67070501001" }).run();

  expectThrows("a second link for one student ID", () =>
    mem.insert(s.links).values({ discordUserId: "u2", studentId: "67070501001" }).run(),
  );
  expectThrows("a second link for one Discord user", () =>
    mem.insert(s.links).values({ discordUserId: "u1", studentId: "67070501002" }).run(),
  );
  expectThrows("a duplicate game slug", () =>
    mem
      .insert(s.games)
      .values({
        emoji: "🍗",
        managerRoleId: "m2",
        name: "Other",
        roleId: "r4",
        roleOwned: true,
        slug: "val",
      })
      .run(),
  );
  expectThrows("a duplicate game emoji", () =>
    mem
      .insert(s.games)
      .values({
        emoji: "🔫",
        managerRoleId: "m3",
        name: "Other",
        roleId: "r8",
        roleOwned: true,
        slug: "other",
      })
      .run(),
  );
  expectThrows("a duplicate department slug", () =>
    mem
      .insert(s.departments)
      .values({ name: "x", roleId: "r5", roleOwned: true, slug: "tech" })
      .run(),
  );
  expectThrows("a duplicate team name in one game", () =>
    mem
      .insert(s.teams)
      .values({
        gameId: game.id,
        name: "A",
        roleId: "r6",
        textChannelId: "c3",
        voiceChannelId: "c4",
      })
      .run(),
  );
  expectThrows("a second row for one (student, game)", () =>
    mem.insert(s.participantGames).values({ gameId: game.id, studentId: "67070501001" }).run(),
  );
  mem.insert(s.participants).values({ nickname: "ต้น", studentId: "67070501004" }).run();
  expectThrows("a repeated in-game identifier in one game", () =>
    mem.insert(s.participantGames).values({ gameId: game.id, studentId: "67070501004" }).run(),
  );
  expectThrows("a second row for one (student, department)", () =>
    mem
      .insert(s.staffDepartments)
      .values({ departmentId: dept.id, studentId: "67070501002" })
      .run(),
  );
  expectThrows("an alumni participant without a secret", () =>
    mem
      .insert(s.participants)
      .values({ alumni: true, nickname: "x", studentId: "60070501003" })
      .run(),
  );
  expectThrows("a row pointing at a missing game", () =>
    mem.insert(s.participantGames).values({ gameId: 999, studentId: "67070501001" }).run(),
  );

  // Deleting a team clears it from its members' rows.
  mem.delete(s.teams).where(eq(s.teams.id, team.id)).run();
  const row = mem.select().from(s.participantGames).get();
  if (row?.teamId !== null) {
    throw new Error(`expected team delete to set team_id null, got ${row?.teamId}`);
  }

  // Deleting a game removes everything that hangs off it.
  mem
    .insert(s.teams)
    .values({ gameId: game.id, name: "B", roleId: "r7", textChannelId: "c5", voiceChannelId: "c6" })
    .run();
  mem.delete(s.games).where(eq(s.games.id, game.id)).run();
  for (const table of [s.teams, s.gameCategories, s.participantGames, s.gameManagers]) {
    const left = mem.select({ n: count() }).from(table).get();
    if (left?.n !== 0) {
      throw new Error(`expected game delete to cascade, ${left?.n} rows left`);
    }
  }

  mem.$client.close();
  console.log("db self-check passed");
}
