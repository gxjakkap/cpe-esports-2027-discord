// Department queries. Handlers import this lazily (it pulls in bun:sqlite).
// Design: docs/feature/9-departments/plan.md#department-storets.
import { deepStrictEqual } from "node:assert/strict";
import { asc, count, eq, inArray, or, sql } from "drizzle-orm";
import type { Db } from "./db.js";
import type { DepartmentFootprint, Overlap } from "./department-rules.js";
import * as s from "./schema.js";

export type Department = typeof s.departments.$inferSelect;
export type NewDepartment = Omit<typeof s.departments.$inferInsert, "id">;

export function getDepartmentBySlug(db: Db, slug: string): Department | undefined {
  return db.select().from(s.departments).where(eq(s.departments.slug, slug)).get();
}

/** Name or slug containing `text`, ignoring ASCII case; creation order, at most 25. */
export function searchDepartments(db: Db, text: string): Department[] {
  const needle = text.trim().toLowerCase();
  return db
    .select()
    .from(s.departments)
    .where(
      or(
        sql`instr(lower(${s.departments.name}), ${needle}) > 0`,
        sql`instr(${s.departments.slug}, ${needle}) > 0`,
      ),
    )
    .orderBy(asc(s.departments.id))
    .limit(25)
    .all();
}

export function createDepartment(db: Db, department: NewDepartment): Department {
  return db.insert(s.departments).values(department).returning().get();
}

export function updateDepartment(
  db: Db,
  id: number,
  changes: { name?: string; barred?: boolean },
): void {
  db.update(s.departments).set(changes).where(eq(s.departments.id, id)).run();
}

/** The FK cascades to staff_departments; staff records stay. */
export function deleteDepartment(db: Db, id: number): void {
  db.delete(s.departments).where(eq(s.departments.id, id)).run();
}

/** Discord user IDs of linked staff in the department, sorted. */
export function getSyncUserIds(db: Db, departmentId: number): string[] {
  const members = db
    .select({ studentId: s.staffDepartments.studentId })
    .from(s.staffDepartments)
    .where(eq(s.staffDepartments.departmentId, departmentId));
  return db
    .select({ userId: s.links.discordUserId })
    .from(s.links)
    .where(inArray(s.links.studentId, members))
    .orderBy(asc(s.links.discordUserId))
    .all()
    .map((row) => row.userId);
}

/** Everything a delete touches that the DB knows; the caller adds the role holders. */
export function getFootprint(
  db: Db,
  department: Department,
): Omit<DepartmentFootprint, "roleHolders"> {
  const staffRows =
    db
      .select({ n: count() })
      .from(s.staffDepartments)
      .where(eq(s.staffDepartments.departmentId, department.id))
      .get()?.n ?? 0;
  return { department, staffRows, syncUserIds: getSyncUserIds(db, department.id) };
}

/** Students in the department who are also participants, sorted by student ID. */
export function getOverlaps(db: Db, departmentId: number): Overlap[] {
  const rows = db
    .select({
      discordUserId: s.links.discordUserId,
      nickname: s.participants.nickname,
      studentId: s.participants.studentId,
    })
    .from(s.staffDepartments)
    .innerJoin(s.participants, eq(s.participants.studentId, s.staffDepartments.studentId))
    .leftJoin(s.links, eq(s.links.studentId, s.participants.studentId))
    .where(eq(s.staffDepartments.departmentId, departmentId))
    .orderBy(asc(s.participants.studentId))
    .all();
  if (rows.length === 0) {
    return [];
  }
  const games = Map.groupBy(
    db
      .select({ emoji: s.games.emoji, name: s.games.name, studentId: s.participantGames.studentId })
      .from(s.participantGames)
      .innerJoin(s.games, eq(s.games.id, s.participantGames.gameId))
      .where(
        inArray(
          s.participantGames.studentId,
          rows.map((row) => row.studentId),
        ),
      )
      .orderBy(asc(s.games.id))
      .all(),
    (row) => row.studentId,
  );
  return rows.map((row) => ({
    ...row,
    games: (games.get(row.studentId) ?? []).map(({ emoji, name }) => ({ emoji, name })),
  }));
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/department-store.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");

  const db = createDb(":memory:");
  const tech = createDepartment(db, {
    barred: false,
    name: "เทคนิค",
    roleId: "d1",
    roleOwned: true,
    slug: "tech",
  });
  const pr = createDepartment(db, {
    name: "ประชาสัมพันธ์",
    roleId: "d2",
    roleOwned: false,
    slug: "pr",
  });

  deepStrictEqual(getDepartmentBySlug(db, "tech")?.id, tech.id);
  deepStrictEqual(getDepartmentBySlug(db, "pr")?.barred, false);
  deepStrictEqual(getDepartmentBySlug(db, "nope"), undefined);
  deepStrictEqual(
    searchDepartments(db, "").map((d) => d.slug),
    ["tech", "pr"],
  );
  deepStrictEqual(
    searchDepartments(db, "เทค").map((d) => d.slug),
    ["tech"],
  );
  deepStrictEqual(
    searchDepartments(db, "PR").map((d) => d.slug),
    ["pr"],
  );

  updateDepartment(db, tech.id, { barred: true });
  deepStrictEqual(getDepartmentBySlug(db, "tech")?.barred, true);
  deepStrictEqual(getDepartmentBySlug(db, "tech")?.name, "เทคนิค");
  updateDepartment(db, tech.id, { name: "Tech" });
  deepStrictEqual(getDepartmentBySlug(db, "tech")?.name, "Tech");

  const [val, rov] = db
    .insert(s.games)
    .values([
      {
        emoji: "🔫",
        managerRoleId: "m1",
        name: "Valorant",
        roleId: "g1",
        roleOwned: true,
        slug: "val",
      },
      { emoji: "🍗", managerRoleId: "m2", name: "RoV", roleId: "g2", roleOwned: true, slug: "rov" },
    ])
    .returning()
    .all();
  // s1: tech only. both: tech + participant in rov then val. other: pr + participant. p: player only.
  db.insert(s.staff)
    .values(["s1", "both", "other"].map((studentId) => ({ nickname: studentId, studentId })))
    .run();
  db.insert(s.staffDepartments)
    .values([
      { departmentId: tech.id, studentId: "s1" },
      { departmentId: tech.id, studentId: "both" },
      { departmentId: pr.id, studentId: "other" },
    ])
    .run();
  db.insert(s.participants)
    .values(["both", "other", "p"].map((studentId) => ({ nickname: `${studentId}!`, studentId })))
    .run();
  db.insert(s.participantGames)
    .values([
      { gameId: rov!.id, studentId: "both" },
      { gameId: val!.id, studentId: "both" },
      { gameId: val!.id, inGameIdentifier: "other#1", studentId: "other" },
    ])
    .run();
  db.insert(s.links)
    .values([
      { discordUserId: "u2", studentId: "both" },
      { discordUserId: "u1", studentId: "s1" },
      { discordUserId: "u3", studentId: "other" },
    ])
    .run();

  deepStrictEqual(getOverlaps(db, tech.id), [
    {
      discordUserId: "u2",
      games: [
        { emoji: "🔫", name: "Valorant" },
        { emoji: "🍗", name: "RoV" },
      ],
      nickname: "both!",
      studentId: "both",
    },
  ]);
  db.delete(s.links).where(eq(s.links.studentId, "other")).run();
  deepStrictEqual(getOverlaps(db, pr.id), [
    {
      discordUserId: null,
      games: [{ emoji: "🔫", name: "Valorant" }],
      nickname: "other!",
      studentId: "other",
    },
  ]);

  const fresh = getDepartmentBySlug(db, "tech")!;
  deepStrictEqual(getFootprint(db, fresh), {
    department: fresh,
    staffRows: 2,
    syncUserIds: ["u1", "u2"],
  });
  deepStrictEqual(getSyncUserIds(db, pr.id), []);

  deleteDepartment(db, tech.id);
  deepStrictEqual(getDepartmentBySlug(db, "tech"), undefined);
  deepStrictEqual(getFootprint(db, tech).staffRows, 0);
  deepStrictEqual(getOverlaps(db, tech.id), []);
  deepStrictEqual(db.select().from(s.staff).all().length, 3);
  deepStrictEqual(getDepartmentBySlug(db, "pr")?.id, pr.id);

  db.$client.close();
  console.log("department-store self-check passed");
}
