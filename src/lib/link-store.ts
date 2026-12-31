// Link and roster-membership queries for /link, /unlink and /participant remove. Handlers import
// this lazily (it pulls in bun:sqlite). Design: docs/feature/15-link-commands/plan.md.
import { deepStrictEqual } from "node:assert/strict";
import { and, count, eq } from "drizzle-orm";
import type { Db } from "./db.js";
import * as s from "./schema.js";

export type Link = typeof s.links.$inferSelect;

export function getLinkByUser(db: Db, discordUserId: string): Link | undefined {
  return db.select().from(s.links).where(eq(s.links.discordUserId, discordUserId)).get();
}

export function getLinkByStudent(db: Db, studentId: string): Link | undefined {
  return db.select().from(s.links).where(eq(s.links.studentId, studentId)).get();
}

export function isInRoster(db: Db, studentId: string): boolean {
  const found = (table: typeof s.participants | typeof s.staff) =>
    db
      .select({ studentId: table.studentId })
      .from(table)
      .where(eq(table.studentId, studentId))
      .get() !== undefined;
  return found(s.participants) || found(s.staff);
}

/** Throws on a taken student ID or Discord user: both columns are unique. */
export function insertLink(db: Db, studentId: string, discordUserId: string): void {
  db.insert(s.links).values({ discordUserId, studentId }).run();
}

export function deleteLink(db: Db, discordUserId: string): void {
  db.delete(s.links).where(eq(s.links.discordUserId, discordUserId)).run();
}

export interface PlayerRow {
  nickname: string;
  teamName: string | null;
  userId: string | null;
  /** Games the student plays, this one included. */
  gameCount: number;
}

export function getPlayerRow(db: Db, studentId: string, gameId: number): PlayerRow | undefined {
  const row = db
    .select({
      nickname: s.participants.nickname,
      teamName: s.teams.name,
      userId: s.links.discordUserId,
    })
    .from(s.participantGames)
    .innerJoin(s.participants, eq(s.participants.studentId, s.participantGames.studentId))
    .leftJoin(s.teams, eq(s.teams.id, s.participantGames.teamId))
    .leftJoin(s.links, eq(s.links.studentId, s.participantGames.studentId))
    .where(and(eq(s.participantGames.studentId, studentId), eq(s.participantGames.gameId, gameId)))
    .get();
  if (row === undefined) {
    return undefined;
  }
  const gameCount =
    db
      .select({ n: count() })
      .from(s.participantGames)
      .where(eq(s.participantGames.studentId, studentId))
      .get()?.n ?? 0;
  return { ...row, gameCount };
}

/** Deletes the game row, and the student with it when no game is left. The link stays. */
export function removePlayer(db: Db, studentId: string, gameId: number): void {
  db.transaction((tx) => {
    tx.delete(s.participantGames)
      .where(
        and(eq(s.participantGames.studentId, studentId), eq(s.participantGames.gameId, gameId)),
      )
      .run();
    const left = tx
      .select({ n: count() })
      .from(s.participantGames)
      .where(eq(s.participantGames.studentId, studentId))
      .get();
    if ((left?.n ?? 0) === 0) {
      tx.delete(s.participants).where(eq(s.participants.studentId, studentId)).run();
    }
  });
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/link-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");
  const { createGame } = await import("./game-store.js");

  function expectThrows(label: string, fn: () => unknown) {
    try {
      fn();
    } catch {
      return;
    }
    throw new Error(`expected ${label} to be rejected`);
  }

  const db = createDb(":memory:");
  const val = createGame(
    db,
    { emoji: "🔫", managerRoleId: "m1", name: "V", roleId: "g1", roleOwned: true, slug: "val" },
    "c1",
  );
  const rov = createGame(
    db,
    { emoji: "🍗", managerRoleId: "m2", name: "R", roleId: "g2", roleOwned: true, slug: "rov" },
    "c2",
  );
  const team = db
    .insert(s.teams)
    .values({ gameId: val.id, name: "A", roleId: "t1", textChannelId: "c3", voiceChannelId: "c4" })
    .returning()
    .get();
  db.insert(s.participants).values({ nickname: "กันต์", studentId: "p1" }).run();
  db.insert(s.participantGames)
    .values([
      { gameId: val.id, inGameIdentifier: "a#1", studentId: "p1", teamId: team.id },
      { gameId: rov.id, inGameIdentifier: "1", studentId: "p1" },
    ])
    .run();
  db.insert(s.staff).values({ nickname: "บี", studentId: "s1" }).run();

  // Roster lookups.
  deepStrictEqual(isInRoster(db, "p1"), true);
  deepStrictEqual(isInRoster(db, "s1"), true);
  deepStrictEqual(isInRoster(db, "nobody"), false);

  // Links: insert, both unique keys, delete.
  insertLink(db, "p1", "u1");
  deepStrictEqual(getLinkByUser(db, "u1"), { discordUserId: "u1", studentId: "p1" });
  deepStrictEqual(getLinkByStudent(db, "p1")?.discordUserId, "u1");
  expectThrows("a second link for the student", () => insertLink(db, "p1", "u2"));
  expectThrows("a second link for the user", () => insertLink(db, "s1", "u1"));
  insertLink(db, "s1", "u2");
  deleteLink(db, "u2");
  deepStrictEqual(getLinkByUser(db, "u2"), undefined);
  deepStrictEqual(getLinkByStudent(db, "s1"), undefined);

  // Player rows: team, link and game count.
  deepStrictEqual(getPlayerRow(db, "p1", val.id), {
    gameCount: 2,
    nickname: "กันต์",
    teamName: "A",
    userId: "u1",
  });
  deepStrictEqual(getPlayerRow(db, "s1", val.id), undefined);

  // Removing a middle game keeps the student; the last one deletes them and keeps the link.
  removePlayer(db, "p1", val.id);
  deepStrictEqual(getPlayerRow(db, "p1", val.id), undefined);
  deepStrictEqual(getPlayerRow(db, "p1", rov.id), {
    gameCount: 1,
    nickname: "กันต์",
    teamName: null,
    userId: "u1",
  });
  removePlayer(db, "p1", rov.id);
  deepStrictEqual(isInRoster(db, "p1"), false);
  deepStrictEqual(getLinkByStudent(db, "p1")?.discordUserId, "u1");

  db.$client.close();
  console.log("link-store self-check passed");
}
