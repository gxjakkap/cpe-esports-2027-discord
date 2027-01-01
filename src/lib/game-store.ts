// Game queries. Handlers import this lazily (it pulls in bun:sqlite).
// Design: docs/feature/8-game-commands/plan.md#game-storets.
import { deepStrictEqual } from "node:assert/strict";
import { and, asc, count, eq, inArray, or, type SQL, sql } from "drizzle-orm";
import type { Db } from "./db.js";
import type { GameFootprint, ManagerTarget } from "./game-rules.js";
import * as s from "./schema.js";
import { createSettingsStore } from "./settings-store.js";

export type Game = typeof s.games.$inferSelect;
export type NewGame = Omit<typeof s.games.$inferInsert, "id">;

export function getGameBySlug(db: Db, slug: string): Game | undefined {
  return db.select().from(s.games).where(eq(s.games.slug, slug)).get();
}

export function getGameByEmoji(db: Db, emoji: string): Game | undefined {
  return db.select().from(s.games).where(eq(s.games.emoji, emoji)).get();
}

/** Name or slug containing `text`, ignoring ASCII case; creation order, at most 25. */
export function searchGames(db: Db, text: string): Game[] {
  const needle = text.trim().toLowerCase();
  return db
    .select()
    .from(s.games)
    .where(
      or(
        sql`instr(lower(${s.games.name}), ${needle}) > 0`,
        sql`instr(${s.games.slug}, ${needle}) > 0`,
      ),
    )
    .orderBy(asc(s.games.id))
    .limit(25)
    .all();
}

/** Stores a game and its main category together. */
export function createGame(db: Db, game: NewGame, categoryId: string): Game {
  return db.transaction((tx) => {
    const row = tx.insert(s.games).values(game).returning().get();
    tx.insert(s.gameCategories).values({ categoryId, gameId: row.id, position: 1 }).run();
    return row;
  });
}

export function updateGame(db: Db, id: number, changes: { name?: string; emoji?: string }): void {
  db.update(s.games).set(changes).where(eq(s.games.id, id)).run();
}

/** The FKs cascade to teams, categories, participant rows and manager assignments. */
export function deleteGame(db: Db, id: number): void {
  db.delete(s.games).where(eq(s.games.id, id)).run();
}

export function getCategories(db: Db, gameId: number): { position: number; categoryId: string }[] {
  return db
    .select({ categoryId: s.gameCategories.categoryId, position: s.gameCategories.position })
    .from(s.gameCategories)
    .where(eq(s.gameCategories.gameId, gameId))
    .orderBy(asc(s.gameCategories.position))
    .all();
}

/** Discord user IDs of linked members who play or manage the game, sorted. */
export function getSyncUserIds(db: Db, gameId: number): string[] {
  const players = db
    .select({ studentId: s.participantGames.studentId })
    .from(s.participantGames)
    .where(eq(s.participantGames.gameId, gameId));
  const managers = db
    .select({ studentId: s.gameManagers.studentId })
    .from(s.gameManagers)
    .where(eq(s.gameManagers.gameId, gameId));
  return db
    .select({ userId: s.links.discordUserId })
    .from(s.links)
    .where(or(inArray(s.links.studentId, players), inArray(s.links.studentId, managers)))
    .orderBy(asc(s.links.discordUserId))
    .all()
    .map((row) => row.userId);
}

/** Everything a delete touches that the DB knows; the caller adds the Discord-only parts. */
export function getFootprint(
  db: Db,
  game: Game,
): Omit<GameFootprint, "roleHolders" | "strayChannelIds"> {
  const rows = (table: typeof s.participantGames | typeof s.gameManagers) =>
    db.select({ n: count() }).from(table).where(eq(table.gameId, game.id)).get()?.n ?? 0;
  return {
    categoryIds: getCategories(db, game.id).map((row) => row.categoryId),
    game,
    managerRows: rows(s.gameManagers),
    participantRows: rows(s.participantGames),
    syncUserIds: getSyncUserIds(db, game.id),
    teams: db
      .select({
        name: s.teams.name,
        roleId: s.teams.roleId,
        textChannelId: s.teams.textChannelId,
        voiceChannelId: s.teams.voiceChannelId,
      })
      .from(s.teams)
      .where(eq(s.teams.gameId, game.id))
      .orderBy(asc(s.teams.id))
      .all(),
  };
}

/** Any game, manager, team, department or base role already uses `roleId`. */
export function isRoleInUse(db: Db, roleId: string): boolean {
  const settings = createSettingsStore(db);
  if (settings.get("participantRole") === roleId || settings.get("staffRole") === roleId) {
    return true;
  }
  const hit = (
    table: typeof s.games | typeof s.teams | typeof s.departments,
    where = eq(table.roleId, roleId),
  ) => db.select({ n: count() }).from(table).where(where).get()?.n !== 0;
  return (
    hit(s.games, or(eq(s.games.roleId, roleId), eq(s.games.managerRoleId, roleId))) ||
    hit(s.teams) ||
    hit(s.departments)
  );
}

/** How a student relates to a game, for the `/game mgr` checks. */
export function getManagerFacts(
  db: Db,
  studentId: string,
  gameId: number,
): Omit<ManagerTarget, "studentId"> {
  const found = (
    table: typeof s.staff | typeof s.participantGames | typeof s.gameManagers,
    where: SQL | undefined,
  ) => db.select({ n: count() }).from(table).where(where).get()?.n !== 0;
  const pair = (table: typeof s.participantGames | typeof s.gameManagers) =>
    and(eq(table.studentId, studentId), eq(table.gameId, gameId));
  return {
    isStaff: found(s.staff, eq(s.staff.studentId, studentId)),
    manages: found(s.gameManagers, pair(s.gameManagers)),
    plays: found(s.participantGames, pair(s.participantGames)),
  };
}

/** Throws on a repeat: `(studentId, gameId)` is the primary key. */
export function assignManager(db: Db, studentId: string, gameId: number): void {
  db.insert(s.gameManagers).values({ gameId, studentId }).run();
}

export function unassignManager(db: Db, studentId: string, gameId: number): void {
  db.delete(s.gameManagers)
    .where(and(eq(s.gameManagers.studentId, studentId), eq(s.gameManagers.gameId, gameId)))
    .run();
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/game-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");

  const db = createDb(":memory:");
  const val = createGame(
    db,
    {
      emoji: "🔫",
      managerRoleId: "m1",
      name: "Valorant",
      roleId: "g1",
      roleOwned: true,
      slug: "val",
    },
    "c1",
  );
  const rov = createGame(
    db,
    { emoji: "🍗", managerRoleId: "m2", name: "RoV", roleId: "g2", roleOwned: false, slug: "rov" },
    "c2",
  );
  db.insert(s.gameCategories).values({ categoryId: "c3", gameId: val.id, position: 2 }).run();

  deepStrictEqual(getGameBySlug(db, "val")?.id, val.id);
  deepStrictEqual(getGameBySlug(db, "nope"), undefined);
  deepStrictEqual(getGameByEmoji(db, "🍗")?.id, rov.id);
  deepStrictEqual(
    searchGames(db, "").map((g) => g.slug),
    ["val", "rov"],
  );
  deepStrictEqual(
    searchGames(db, "VALO").map((g) => g.slug),
    ["val"],
  );
  deepStrictEqual(
    searchGames(db, "ro").map((g) => g.slug),
    ["rov"],
  );
  deepStrictEqual(
    getCategories(db, val.id).map((c) => c.categoryId),
    ["c1", "c3"],
  );

  updateGame(db, val.id, { emoji: "🎯" });
  deepStrictEqual(getGameBySlug(db, "val")?.emoji, "🎯");
  deepStrictEqual(getGameBySlug(db, "val")?.name, "Valorant");

  const team = db
    .insert(s.teams)
    .values({ gameId: val.id, name: "A", roleId: "t1", textChannelId: "x1", voiceChannelId: "v1" })
    .returning()
    .get();
  db.insert(s.departments)
    .values({ name: "เทคนิค", roleId: "d1", roleOwned: true, slug: "tech" })
    .run();
  db.insert(s.participants)
    .values([
      { nickname: "a", studentId: "p1" },
      { nickname: "b", studentId: "p2" },
    ])
    .run();
  db.insert(s.participantGames)
    .values([
      { gameId: val.id, studentId: "p1", teamId: team.id },
      { gameId: val.id, inGameIdentifier: "p2#1", studentId: "p2" },
      { gameId: rov.id, studentId: "p2" },
    ])
    .run();
  db.insert(s.staff).values({ nickname: "c", studentId: "s1" }).run();
  db.insert(s.gameManagers).values({ gameId: val.id, studentId: "s1" }).run();
  // p2 is unlinked, so only p1 and s1 get resynced.
  db.insert(s.links)
    .values([
      { discordUserId: "u1", studentId: "p1" },
      { discordUserId: "u9", studentId: "s1" },
    ])
    .run();

  const fresh = getGameBySlug(db, "val")!;
  deepStrictEqual(getFootprint(db, fresh), {
    categoryIds: ["c1", "c3"],
    game: fresh,
    managerRows: 1,
    participantRows: 2,
    syncUserIds: ["u1", "u9"],
    teams: [{ name: "A", roleId: "t1", textChannelId: "x1", voiceChannelId: "v1" }],
  });
  deepStrictEqual(getSyncUserIds(db, rov.id), []);

  createSettingsStore(db).set("staffRole", "S");
  for (const roleId of ["g1", "g2", "m1", "t1", "d1", "S"]) {
    deepStrictEqual(isRoleInUse(db, roleId), true, roleId);
  }
  deepStrictEqual(isRoleInUse(db, "free"), false);

  // Manager facts, assign and unassign.
  deepStrictEqual(getManagerFacts(db, "s1", val.id), {
    isStaff: true,
    manages: true,
    plays: false,
  });
  deepStrictEqual(getManagerFacts(db, "p2", rov.id), {
    isStaff: false,
    manages: false,
    plays: true,
  });
  assignManager(db, "s1", rov.id);
  deepStrictEqual(getManagerFacts(db, "s1", rov.id).manages, true);
  let repeated = false;
  try {
    assignManager(db, "s1", rov.id);
  } catch {
    repeated = true;
  }
  deepStrictEqual(repeated, true, "a repeated assign is rejected");
  unassignManager(db, "s1", rov.id);
  deepStrictEqual(getManagerFacts(db, "s1", rov.id).manages, false);
  deepStrictEqual(getManagerFacts(db, "s1", val.id).manages, true);

  deleteGame(db, val.id);
  deepStrictEqual(getManagerFacts(db, "s1", val.id).manages, false);
  deepStrictEqual(getGameBySlug(db, "val"), undefined);
  deepStrictEqual(getCategories(db, val.id), []);
  deepStrictEqual(getFootprint(db, val).participantRows, 0);
  deepStrictEqual(getGameBySlug(db, "rov")?.id, rov.id);

  db.$client.close();
  console.log("game-store self-check passed");
}
