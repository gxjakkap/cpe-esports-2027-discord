// Reads what the roster import checks against and writes its rows. Handlers import this lazily (it
// pulls in bun:sqlite). Design: docs/feature/11-csv-import/plan.md#import-storets.
import { deepStrictEqual } from "node:assert/strict";
import { asc, eq } from "drizzle-orm";
import type { Db } from "./db.js";
import type {
  ParticipantContext,
  ParticipantRow,
  StaffContext,
  StaffRow,
  StoredRow,
} from "./import-rules.js";
import * as s from "./schema.js";

function loadLinks(db: Db): Map<string, string> {
  return new Map(
    db
      .select()
      .from(s.links)
      .all()
      .map((link) => [link.studentId, link.discordUserId]),
  );
}

// ponytail: reads whole roster tables, like loadSyncData. A few thousand rows at most.
export function loadParticipantContext(db: Db): ParticipantContext {
  const teams = new Map<number, string[]>();
  for (const team of db.select().from(s.teams).orderBy(asc(s.teams.id)).all()) {
    teams.set(team.gameId, [...(teams.get(team.gameId) ?? []), team.name]);
  }

  const rows = new Map<number, Map<string, StoredRow>>();
  for (const row of db
    .select({
      gameId: s.participantGames.gameId,
      inGameIdentifier: s.participantGames.inGameIdentifier,
      inGameName: s.participantGames.inGameName,
      studentId: s.participantGames.studentId,
      teamName: s.teams.name,
    })
    .from(s.participantGames)
    .leftJoin(s.teams, eq(s.teams.id, s.participantGames.teamId))
    .all()) {
    const { gameId, studentId, ...stored } = row;
    rows.set(gameId, (rows.get(gameId) ?? new Map<string, StoredRow>()).set(studentId, stored));
  }

  const barredStaff = new Map<string, string>();
  for (const { name, studentId } of db
    .select({ name: s.departments.name, studentId: s.staffDepartments.studentId })
    .from(s.staffDepartments)
    .innerJoin(s.departments, eq(s.departments.id, s.staffDepartments.departmentId))
    .where(eq(s.departments.barred, true))
    .orderBy(asc(s.departments.id))
    .all()) {
    if (!barredStaff.has(studentId)) {
      barredStaff.set(studentId, name);
    }
  }

  const managed = new Map<string, Set<number>>();
  for (const { gameId, studentId } of db.select().from(s.gameManagers).all()) {
    managed.set(studentId, (managed.get(studentId) ?? new Set()).add(gameId));
  }

  return {
    barredStaff,
    games: new Map(
      db
        .select()
        .from(s.games)
        .all()
        .map(({ emoji, id, name, slug }) => [slug, { emoji, id, name }]),
    ),
    links: loadLinks(db),
    managed,
    participants: new Map(
      db
        .select()
        .from(s.participants)
        .all()
        .map(({ alumni, nickname, studentId }) => [studentId, { alumni, nickname }]),
    ),
    rows,
    teams,
  };
}

/** Stored secret hashes, by student ID. */
export function loadSecretHashes(db: Db): Map<string, string> {
  const hashes = new Map<string, string>();
  for (const { secretHash, studentId } of db.select().from(s.participants).all()) {
    if (secretHash !== null) {
      hashes.set(studentId, secretHash);
    }
  }
  return hashes;
}

export function loadStaffContext(db: Db): StaffContext {
  const rows = new Map<number, Set<string>>();
  for (const { departmentId, studentId } of db.select().from(s.staffDepartments).all()) {
    rows.set(departmentId, (rows.get(departmentId) ?? new Set()).add(studentId));
  }
  return {
    departments: new Map(
      db
        .select()
        .from(s.departments)
        .all()
        .map(({ barred, id, name, slug }) => [slug, { barred, id, name }]),
    ),
    links: loadLinks(db),
    participants: new Set(
      db
        .select({ studentId: s.participants.studentId })
        .from(s.participants)
        .all()
        .map((row) => row.studentId),
    ),
    rows,
    staff: new Map(
      db
        .select()
        .from(s.staff)
        .all()
        .map(({ nickname, studentId }) => [studentId, { nickname }]),
    ),
  };
}

/**
 * Upserts every row in one transaction. `hashes` holds the new secrets' hashes; an alumni without
 * one keeps the stored hash. Every row's team must already exist.
 */
export function applyParticipants(db: Db, rows: ParticipantRow[], hashes: Map<string, string>) {
  db.transaction((tx) => {
    const teamIds = new Map(
      tx
        .select()
        .from(s.teams)
        .all()
        .map((team) => [`${team.gameId}\u0000${team.name}`, team.id]),
    );
    const done = new Set<string>();
    for (const row of rows) {
      if (!done.has(row.studentId)) {
        done.add(row.studentId);
        const hash = hashes.get(row.studentId);
        if (row.alumni && hash === undefined) {
          // Keeps the stored hash. Validation only lets a stored alumni leave the secret blank, and
          // an upsert can't: SQLite checks the insert row's alumni-secret CHECK first.
          tx.update(s.participants)
            .set({ alumni: true, nickname: row.nickname })
            .where(eq(s.participants.studentId, row.studentId))
            .run();
        } else {
          const values = {
            alumni: row.alumni,
            nickname: row.nickname,
            secretHash: row.alumni ? hash! : null,
          };
          tx.insert(s.participants)
            .values({ ...values, studentId: row.studentId })
            .onConflictDoUpdate({ set: values, target: s.participants.studentId })
            .run();
        }
      }

      const teamId = teamIds.get(`${row.gameId}\u0000${row.teamName}`);
      if (teamId === undefined) {
        throw new Error(`Line ${row.line}: team "${row.teamName}" doesn't exist.`);
      }
      const values = {
        inGameIdentifier: row.inGameIdentifier,
        inGameName: row.inGameName,
        teamId,
      };
      tx.insert(s.participantGames)
        .values({ ...values, gameId: row.gameId, studentId: row.studentId })
        .onConflictDoUpdate({
          set: values,
          target: [s.participantGames.studentId, s.participantGames.gameId],
        })
        .run();
    }
  });
}

export function applyStaff(db: Db, rows: StaffRow[]) {
  db.transaction((tx) => {
    for (const row of rows) {
      tx.insert(s.staff)
        .values({ nickname: row.nickname, studentId: row.studentId })
        .onConflictDoUpdate({ set: { nickname: row.nickname }, target: s.staff.studentId })
        .run();
      tx.insert(s.staffDepartments)
        .values({ departmentId: row.departmentId, studentId: row.studentId })
        .onConflictDoNothing()
        .run();
    }
  });
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/import-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");
  const { createGame } = await import("./game-store.js");
  const { createDepartment } = await import("./department-store.js");

  const db = createDb(":memory:");
  const val = createGame(
    db,
    { emoji: "🔫", managerRoleId: "m1", name: "V", roleId: "g1", roleOwned: true, slug: "val" },
    "c1",
  );
  const tech = createDepartment(db, {
    barred: true,
    name: "เทคนิค",
    roleId: "d1",
    roleOwned: true,
    slug: "tech",
  });
  const pr = createDepartment(db, { name: "PR", roleId: "d2", roleOwned: true, slug: "pr" });
  for (const name of ["A", "B"]) {
    db.insert(s.teams)
      .values({ gameId: val.id, name, roleId: `t${name}`, textChannelId: "x", voiceChannelId: "y" })
      .run();
  }

  const row = (overrides: Partial<ParticipantRow>): ParticipantRow => ({
    alumni: false,
    gameId: val.id,
    inGameIdentifier: "p1#1",
    inGameName: "p1",
    line: 2,
    nickname: "หนึ่ง",
    secret: null,
    studentId: "p1",
    teamName: "A",
    ...overrides,
  });
  const alum = row({
    alumni: true,
    inGameIdentifier: "p2#1",
    nickname: "สอง",
    secret: "pw",
    studentId: "p2",
  });

  applyParticipants(db, [row({}), alum], new Map([["p2", "hash1"]]));
  applyParticipants(db, [row({}), alum], new Map([["p2", "hash1"]]));
  deepStrictEqual(db.select().from(s.participantGames).all().length, 2);
  deepStrictEqual(loadSecretHashes(db), new Map([["p2", "hash1"]]));

  // A blank secret keeps the hash; a move to team B and a new identifier update the row.
  applyParticipants(
    db,
    [{ ...alum, inGameIdentifier: "new#1", secret: null, teamName: "B" }],
    new Map(),
  );
  deepStrictEqual(loadSecretHashes(db), new Map([["p2", "hash1"]]));

  const ctx = loadParticipantContext(db);
  deepStrictEqual(ctx.teams.get(val.id), ["A", "B"]);
  deepStrictEqual(ctx.rows.get(val.id)?.get("p2"), {
    inGameIdentifier: "new#1",
    inGameName: "p1",
    teamName: "B",
  });
  deepStrictEqual(ctx.participants.get("p2"), { alumni: true, nickname: "สอง" });
  deepStrictEqual(ctx.games.get("val"), { emoji: "🔫", id: val.id, name: "V" });

  // alumni=false clears the hash; p1, missing from this file, stays.
  applyParticipants(db, [{ ...alum, alumni: false, secret: null }], new Map());
  deepStrictEqual(loadSecretHashes(db), new Map());
  deepStrictEqual(loadParticipantContext(db).participants.size, 2);

  let threw = false;
  try {
    applyParticipants(db, [row({ teamName: "Nope" })], new Map());
  } catch {
    threw = true;
  }
  deepStrictEqual(threw, true);

  const staffRow = { departmentId: tech.id, line: 2, nickname: "บี", studentId: "p1" };
  applyStaff(db, [staffRow, { ...staffRow, departmentId: pr.id }]);
  applyStaff(db, [{ ...staffRow, nickname: "บีบี" }]);
  db.insert(s.links).values({ discordUserId: "u1", studentId: "p1" }).run();
  db.insert(s.gameManagers).values({ gameId: val.id, studentId: "p1" }).run();

  const staffCtx = loadStaffContext(db);
  deepStrictEqual(staffCtx.staff.get("p1"), { nickname: "บีบี" });
  deepStrictEqual(staffCtx.rows.get(pr.id), new Set(["p1"]));
  deepStrictEqual(staffCtx.participants, new Set(["p1", "p2"]));
  deepStrictEqual(staffCtx.departments.get("tech"), { barred: true, id: tech.id, name: "เทคนิค" });
  const after = loadParticipantContext(db);
  deepStrictEqual(after.barredStaff, new Map([["p1", "เทคนิค"]]));
  deepStrictEqual(after.managed, new Map([["p1", new Set([val.id])]]));
  deepStrictEqual(after.links, new Map([["p1", "u1"]]));

  db.$client.close();
  console.log("import-store self-check passed");
}
