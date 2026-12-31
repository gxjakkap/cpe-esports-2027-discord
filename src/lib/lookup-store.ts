// Reads for /lookup and /unverified. Handlers import this lazily (it pulls in bun:sqlite).
// Design: docs/feature/17-admin-reads/plan.md#lookup-storets.
import { deepStrictEqual } from "node:assert/strict";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "./db.js";
import type { StudentRecord, UnverifiedPlayer, UnverifiedStaff } from "./lookup-rules.js";
import * as s from "./schema.js";

export function getLinkByUser(db: Db, userId: string): string | undefined {
  return db.select().from(s.links).where(eq(s.links.discordUserId, userId)).get()?.studentId;
}

export function getLinkByStudent(db: Db, studentId: string): string | undefined {
  return db.select().from(s.links).where(eq(s.links.studentId, studentId)).get()?.discordUserId;
}

export function getFailedAttempts(db: Db, userId: string): number {
  return (
    db.select().from(s.alumniAttempts).where(eq(s.alumniAttempts.discordUserId, userId)).get()
      ?.failedCount ?? 0
  );
}

export function getStudentRecord(db: Db, studentId: string): StudentRecord {
  const p = db.select().from(s.participants).where(eq(s.participants.studentId, studentId)).get();
  const st = db.select().from(s.staff).where(eq(s.staff.studentId, studentId)).get();
  return {
    participant:
      p === undefined
        ? null
        : {
            alumni: p.alumni,
            games: db
              .select({
                emoji: s.games.emoji,
                inGameIdentifier: s.participantGames.inGameIdentifier,
                inGameName: s.participantGames.inGameName,
                name: s.games.name,
                team: s.teams.name,
              })
              .from(s.participantGames)
              .innerJoin(s.games, eq(s.games.id, s.participantGames.gameId))
              .leftJoin(s.teams, eq(s.teams.id, s.participantGames.teamId))
              .where(eq(s.participantGames.studentId, studentId))
              .orderBy(asc(s.games.id))
              .all(),
            nickname: p.nickname,
          },
    staff:
      st === undefined
        ? null
        : {
            departments: db
              .select({ barred: s.departments.barred, name: s.departments.name })
              .from(s.staffDepartments)
              .innerJoin(s.departments, eq(s.departments.id, s.staffDepartments.departmentId))
              .where(eq(s.staffDepartments.studentId, studentId))
              .orderBy(asc(s.departments.id))
              .all(),
            managed: db
              .select({ emoji: s.games.emoji, name: s.games.name })
              .from(s.gameManagers)
              .innerJoin(s.games, eq(s.games.id, s.gameManagers.gameId))
              .where(eq(s.gameManagers.studentId, studentId))
              .orderBy(asc(s.games.id))
              .all(),
            nickname: st.nickname,
          },
  };
}

export function countPlayers(db: Db, gameId: number): number {
  return (
    db
      .select({ n: count() })
      .from(s.participantGames)
      .where(eq(s.participantGames.gameId, gameId))
      .get()?.n ?? 0
  );
}

/** Unlinked participant rows, of one game or all; by game creation, then student ID. */
export function listUnverifiedPlayers(db: Db, gameId?: number): UnverifiedPlayer[] {
  return db
    .select({
      gameEmoji: s.games.emoji,
      gameId: s.games.id,
      gameName: s.games.name,
      nickname: s.participants.nickname,
      studentId: s.participantGames.studentId,
      team: s.teams.name,
    })
    .from(s.participantGames)
    .innerJoin(s.participants, eq(s.participants.studentId, s.participantGames.studentId))
    .innerJoin(s.games, eq(s.games.id, s.participantGames.gameId))
    .leftJoin(s.teams, eq(s.teams.id, s.participantGames.teamId))
    .leftJoin(s.links, eq(s.links.studentId, s.participantGames.studentId))
    .where(
      and(
        isNull(s.links.studentId),
        gameId === undefined ? undefined : eq(s.participantGames.gameId, gameId),
      ),
    )
    .orderBy(asc(s.games.id), asc(s.participantGames.studentId))
    .all();
}

/** Unlinked staff, one row per department; by department creation (none last), then student ID. */
export function listUnverifiedStaff(db: Db): UnverifiedStaff[] {
  return db
    .select({
      departmentId: s.departments.id,
      departmentName: s.departments.name,
      nickname: s.staff.nickname,
      studentId: s.staff.studentId,
    })
    .from(s.staff)
    .leftJoin(s.staffDepartments, eq(s.staffDepartments.studentId, s.staff.studentId))
    .leftJoin(s.departments, eq(s.departments.id, s.staffDepartments.departmentId))
    .leftJoin(s.links, eq(s.links.studentId, s.staff.studentId))
    .where(isNull(s.links.studentId))
    .orderBy(sql`${s.departments.id} is null`, asc(s.departments.id), asc(s.staff.studentId))
    .all();
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/lookup-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");
  const { createGame } = await import("./game-store.js");
  const { createDepartment } = await import("./department-store.js");
  const { insertTeam } = await import("./team-store.js");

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
  const tech = createDepartment(db, {
    barred: true,
    name: "T",
    roleId: "d1",
    roleOwned: true,
    slug: "tech",
  });
  const gfx = createDepartment(db, {
    barred: false,
    name: "G",
    roleId: "d2",
    roleOwned: true,
    slug: "gfx",
  });
  const alpha = insertTeam(db, {
    gameId: val.id,
    name: "Alpha",
    roleId: "r1",
    textChannelId: "t1",
    voiceChannelId: "v1",
  });

  db.insert(s.participants)
    .values([
      { alumni: true, nickname: "a", secretHash: "h", studentId: "p1" },
      { nickname: "b", studentId: "p2" },
    ])
    .run();
  db.insert(s.participantGames)
    .values([
      { gameId: rov.id, inGameIdentifier: "9", inGameName: "a2", studentId: "p1" },
      {
        gameId: val.id,
        inGameIdentifier: "a#1",
        inGameName: "a",
        studentId: "p1",
        teamId: alpha.id,
      },
      { gameId: val.id, inGameIdentifier: "b#1", inGameName: "b", studentId: "p2" },
    ])
    .run();
  db.insert(s.staff)
    .values([
      { nickname: "sa", studentId: "p1" },
      { nickname: "s3", studentId: "s3" },
      { nickname: "s4", studentId: "s4" },
    ])
    .run();
  db.insert(s.staffDepartments)
    .values([
      { departmentId: gfx.id, studentId: "p1" },
      { departmentId: tech.id, studentId: "p1" },
      { departmentId: gfx.id, studentId: "s3" },
    ])
    .run();
  db.insert(s.gameManagers).values({ gameId: rov.id, studentId: "p1" }).run();
  db.insert(s.links)
    .values([
      { discordUserId: "u1", studentId: "p1" },
      { discordUserId: "u9", studentId: "x9" },
    ])
    .run();
  db.insert(s.alumniAttempts).values({ discordUserId: "u1", failedCount: 3 }).run();

  deepStrictEqual(getLinkByUser(db, "u1"), "p1");
  deepStrictEqual(getLinkByUser(db, "u2"), undefined);
  deepStrictEqual(getLinkByStudent(db, "p1"), "u1");
  deepStrictEqual(getLinkByStudent(db, "p2"), undefined);
  deepStrictEqual(getFailedAttempts(db, "u1"), 3);
  deepStrictEqual(getFailedAttempts(db, "u2"), 0);

  deepStrictEqual(getStudentRecord(db, "p1"), {
    participant: {
      alumni: true,
      games: [
        { emoji: "🔫", inGameIdentifier: "a#1", inGameName: "a", name: "V", team: "Alpha" },
        { emoji: "🍗", inGameIdentifier: "9", inGameName: "a2", name: "R", team: null },
      ],
      nickname: "a",
    },
    staff: {
      departments: [
        { barred: true, name: "T" },
        { barred: false, name: "G" },
      ],
      managed: [{ emoji: "🍗", name: "R" }],
      nickname: "sa",
    },
  });
  deepStrictEqual(getStudentRecord(db, "s4"), {
    participant: null,
    staff: { departments: [], managed: [], nickname: "s4" },
  });
  deepStrictEqual(getStudentRecord(db, "x9"), { participant: null, staff: null });

  deepStrictEqual(countPlayers(db, val.id), 2);
  deepStrictEqual(listUnverifiedPlayers(db), [
    { gameEmoji: "🔫", gameId: val.id, gameName: "V", nickname: "b", studentId: "p2", team: null },
  ]);
  deepStrictEqual(listUnverifiedPlayers(db, rov.id), []);
  deepStrictEqual(listUnverifiedStaff(db), [
    { departmentId: gfx.id, departmentName: "G", nickname: "s3", studentId: "s3" },
    { departmentId: null, departmentName: null, nickname: "s4", studentId: "s4" },
  ]);

  db.$client.close();
  console.log("lookup-store self-check passed");
}
