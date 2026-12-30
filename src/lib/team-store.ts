// Team queries. Handlers import this lazily (it pulls in bun:sqlite).
// Design: docs/feature/10-team-commands/plan.md#team-storets.
import { deepStrictEqual } from "node:assert/strict";
import { and, asc, count, eq, sql } from "drizzle-orm";
import type { Db } from "./db.js";
import * as s from "./schema.js";
import type { ListedMember } from "./team-rules.js";

export type Team = typeof s.teams.$inferSelect;
export type NewTeam = Omit<typeof s.teams.$inferInsert, "id">;

export function getTeam(db: Db, gameId: number, name: string): Team | undefined {
  return db
    .select()
    .from(s.teams)
    .where(and(eq(s.teams.gameId, gameId), eq(s.teams.name, name)))
    .get();
}

export function listTeams(db: Db, gameId: number): Team[] {
  return db.select().from(s.teams).where(eq(s.teams.gameId, gameId)).orderBy(asc(s.teams.id)).all();
}

/** Teams of the game whose name contains `text`, ignoring ASCII case; creation order, at most 25. */
export function searchTeams(db: Db, gameId: number, text: string): Team[] {
  return db
    .select()
    .from(s.teams)
    .where(
      and(
        eq(s.teams.gameId, gameId),
        sql`instr(lower(${s.teams.name}), ${text.trim().toLowerCase()}) > 0`,
      ),
    )
    .orderBy(asc(s.teams.id))
    .limit(25)
    .all();
}

/** Stores a team, and the overflow category made for it if there is one, together. */
export function insertTeam(
  db: Db,
  team: NewTeam,
  overflow?: { position: number; categoryId: string },
): Team {
  return db.transaction((tx) => {
    if (overflow !== undefined) {
      tx.insert(s.gameCategories)
        .values({ ...overflow, gameId: team.gameId })
        .run();
    }
    return tx.insert(s.teams).values(team).returning().get();
  });
}

/** The FK clears `teamId` on the team's participant rows. */
export function deleteTeam(db: Db, id: number): void {
  db.delete(s.teams).where(eq(s.teams.id, id)).run();
}

export function countTeamRows(db: Db, teamId: number): number {
  return (
    db
      .select({ n: count() })
      .from(s.participantGames)
      .where(eq(s.participantGames.teamId, teamId))
      .get()?.n ?? 0
  );
}

/** Every player of the game, with their team and linked Discord user. */
export function listTeamMembers(db: Db, gameId: number): ListedMember[] {
  return db
    .select({
      inGameIdentifier: s.participantGames.inGameIdentifier,
      inGameName: s.participantGames.inGameName,
      nickname: s.participants.nickname,
      studentId: s.participantGames.studentId,
      teamId: s.participantGames.teamId,
      userId: s.links.discordUserId,
    })
    .from(s.participantGames)
    .innerJoin(s.participants, eq(s.participants.studentId, s.participantGames.studentId))
    .leftJoin(s.links, eq(s.links.studentId, s.participantGames.studentId))
    .where(eq(s.participantGames.gameId, gameId))
    .orderBy(asc(s.participantGames.studentId))
    .all();
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/team-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");
  const { createGame, getCategories } = await import("./game-store.js");

  const db = createDb(":memory:");
  const val = createGame(
    db,
    { emoji: "🔫", managerRoleId: "m1", name: "V", roleId: "g1", roleOwned: true, slug: "val" },
    "c1",
  );
  const rov = createGame(
    db,
    { emoji: "🍗", managerRoleId: "m2", name: "R", roleId: "g2", roleOwned: true, slug: "rov" },
    "c9",
  );
  const channels = (n: number) => ({
    roleId: `r${n}`,
    textChannelId: `t${n}`,
    voiceChannelId: `v${n}`,
  });

  const alpha = insertTeam(db, { gameId: val.id, name: "Alpha", ...channels(1) });
  const beta = insertTeam(
    db,
    { gameId: val.id, name: "Beta Squad", ...channels(2) },
    {
      categoryId: "c2",
      position: 2,
    },
  );
  insertTeam(db, { gameId: rov.id, name: "Alpha", ...channels(3) });
  deepStrictEqual(
    getCategories(db, val.id).map((c) => c.categoryId),
    ["c1", "c2"],
  );
  deepStrictEqual(getTeam(db, val.id, "Alpha")?.id, alpha.id);
  deepStrictEqual(getTeam(db, val.id, "alpha"), undefined);
  deepStrictEqual(
    listTeams(db, val.id).map((t) => t.name),
    ["Alpha", "Beta Squad"],
  );
  deepStrictEqual(
    searchTeams(db, val.id, "SQUAD").map((t) => t.id),
    [beta.id],
  );
  deepStrictEqual(searchTeams(db, val.id, "").length, 2);

  db.insert(s.participants)
    .values([
      { nickname: "a", studentId: "p1" },
      { nickname: "b", studentId: "p2" },
      { nickname: "c", studentId: "p3" },
    ])
    .run();
  db.insert(s.participantGames)
    .values([
      { gameId: val.id, studentId: "p2", teamId: alpha.id },
      {
        gameId: val.id,
        inGameIdentifier: "p1#1",
        inGameName: "p1",
        studentId: "p1",
        teamId: alpha.id,
      },
      { gameId: val.id, inGameIdentifier: "p3#1", studentId: "p3" },
      { gameId: rov.id, studentId: "p3" },
    ])
    .run();
  db.insert(s.links).values({ discordUserId: "u1", studentId: "p1" }).run();

  const ign = { inGameIdentifier: "", inGameName: "" };
  deepStrictEqual(listTeamMembers(db, val.id), [
    {
      inGameIdentifier: "p1#1",
      inGameName: "p1",
      nickname: "a",
      studentId: "p1",
      teamId: alpha.id,
      userId: "u1",
    },
    { ...ign, nickname: "b", studentId: "p2", teamId: alpha.id, userId: null },
    {
      ...ign,
      inGameIdentifier: "p3#1",
      nickname: "c",
      studentId: "p3",
      teamId: null,
      userId: null,
    },
  ]);
  deepStrictEqual(countTeamRows(db, alpha.id), 2);

  deleteTeam(db, alpha.id);
  deepStrictEqual(getTeam(db, val.id, "Alpha"), undefined);
  deepStrictEqual(
    listTeamMembers(db, val.id).map((m) => m.teamId),
    [null, null, null],
  );
  deepStrictEqual(getTeam(db, rov.id, "Alpha")?.name, "Alpha");

  db.$client.close();
  console.log("team-store self-check passed");
}
