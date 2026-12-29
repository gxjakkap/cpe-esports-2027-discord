// Loads what sync needs from the DB and runs it for a guild member. Handlers import this lazily
// (it pulls in bun:sqlite). Design: docs/feature/7-member-sync/plan.md.
import { deepStrictEqual } from "node:assert/strict";
import type { GuildMember } from "discord.js";
import { type Db, getDb } from "./db.js";
import { type MemberState, type SyncPlan, applySync, isNoop, planSync } from "./member-sync.js";
import * as s from "./schema.js";
import { createSettingsStore } from "./settings-store.js";

export interface SyncData {
  /** Discord user id → student ID. */
  links: Map<string, string>;
  managed: Set<string>;
  participantRole: string | null;
  staffRole: string | null;
  stateFor: (studentId: string) => MemberState;
}

// ponytail: reads every roster table on each call. A few thousand rows at most, so one read beats a
// query per member; switch to per-student queries if it shows up in timing.
export function loadSyncData(db: Db): SyncData {
  const settings = createSettingsStore(db);
  const participantRole = settings.get("participantRole");
  const staffRole = settings.get("staffRole");

  const games = new Map(
    db
      .select()
      .from(s.games)
      .all()
      .map((game) => [game.id, game]),
  );
  const teams = new Map(
    db
      .select()
      .from(s.teams)
      .all()
      .map((team) => [team.id, team]),
  );
  const departments = new Map(
    db
      .select()
      .from(s.departments)
      .all()
      .map((dept) => [dept.id, dept]),
  );
  const participants = new Map(
    db
      .select()
      .from(s.participants)
      .all()
      .map((row) => [row.studentId, row]),
  );
  const staff = new Map(
    db
      .select()
      .from(s.staff)
      .all()
      .map((row) => [row.studentId, row]),
  );
  const playing = Map.groupBy(db.select().from(s.participantGames).all(), (row) => row.studentId);
  const inDepartments = Map.groupBy(
    db.select().from(s.staffDepartments).all(),
    (row) => row.studentId,
  );
  const managing = Map.groupBy(db.select().from(s.gameManagers).all(), (row) => row.studentId);
  const links = new Map(
    db
      .select()
      .from(s.links)
      .all()
      .map((link) => [link.discordUserId, link.studentId]),
  );

  const managed = new Set<string>();
  for (const roleId of [participantRole, staffRole]) {
    if (roleId !== null) {
      managed.add(roleId);
    }
  }
  for (const game of games.values()) {
    managed.add(game.roleId).add(game.managerRoleId);
  }
  for (const team of teams.values()) {
    managed.add(team.roleId);
  }
  for (const dept of departments.values()) {
    managed.add(dept.roleId);
  }

  // The FKs guarantee every game, team and department id below exists.
  const game = (gameId: number) => games.get(gameId)!;

  function stateFor(studentId: string): MemberState {
    const p = participants.get(studentId);
    const st = staff.get(studentId);
    return {
      participant:
        p === undefined
          ? null
          : {
              games: (playing.get(studentId) ?? []).map((row) => ({
                emoji: game(row.gameId).emoji,
                gameId: row.gameId,
                roleId: game(row.gameId).roleId,
                teamRoleId: row.teamId === null ? null : teams.get(row.teamId)!.roleId,
              })),
              nickname: p.nickname,
            },
      staff:
        st === undefined
          ? null
          : {
              departmentRoleIds: (inDepartments.get(studentId) ?? []).map(
                (row) => departments.get(row.departmentId)!.roleId,
              ),
              managed: (managing.get(studentId) ?? []).map((row) => ({
                emoji: game(row.gameId).emoji,
                gameId: row.gameId,
                managerRoleId: game(row.gameId).managerRoleId,
              })),
              nickname: st.nickname,
            },
      studentId,
    };
  }

  return { links, managed, participantRole, staffRole, stateFor };
}

export type SyncResult =
  | { linked: false }
  | { linked: true; studentId: string; plan: SyncPlan; failed: string[] };

/** Syncs one member. Pass `data` when syncing many, so the DB is read once. */
export async function syncMember(
  member: GuildMember,
  data: SyncData = loadSyncData(getDb()),
): Promise<SyncResult> {
  const studentId = data.links.get(member.id);
  if (studentId === undefined) {
    return { linked: false };
  }
  const plan = planSync(
    data.stateFor(studentId),
    { ...data, guildRoleIds: new Set(member.guild.roles.cache.keys()) },
    { nickname: member.nickname, roleIds: member.roles.cache.keys() },
  );
  const failed = isNoop(plan) ? [] : await applySync(member, plan);
  return { failed, linked: true, plan, studentId };
}

// ponytail: no vitest coverage here, same reason as db.ts. Self-check:
// `SKIP_ENV_VALIDATION=true bun run src/lib/member-state.ts`.
if (import.meta.main) {
  const { createDb } = await import("./db.js");

  const db = createDb(":memory:");
  createSettingsStore(db).set("participantRole", "P");
  const val = db
    .insert(s.games)
    .values({
      emoji: "🔫",
      managerRoleId: "m1",
      name: "V",
      roleId: "g1",
      roleOwned: true,
      slug: "v",
    })
    .returning()
    .get();
  const rov = db
    .insert(s.games)
    .values({
      emoji: "🍗",
      managerRoleId: "m2",
      name: "R",
      roleId: "g2",
      roleOwned: false,
      slug: "r",
    })
    .returning()
    .get();
  const dept = db
    .insert(s.departments)
    .values({ name: "ทะเบียน", roleId: "d1", roleOwned: true, slug: "reg" })
    .returning()
    .get();
  const team = db
    .insert(s.teams)
    .values({ gameId: val.id, name: "A", roleId: "t1", textChannelId: "c1", voiceChannelId: "c2" })
    .returning()
    .get();

  // "both" plays rov and manages val; "player" plays val in team A; "ext" is linked but in no roster.
  db.insert(s.participants)
    .values([
      { nickname: "กันต์", studentId: "player" },
      { nickname: "ผู้เล่น", studentId: "both" },
    ])
    .run();
  db.insert(s.participantGames)
    .values([
      { gameId: val.id, studentId: "player", teamId: team.id },
      { gameId: rov.id, studentId: "both" },
    ])
    .run();
  db.insert(s.staff).values({ nickname: "บี", studentId: "both" }).run();
  db.insert(s.staffDepartments).values({ departmentId: dept.id, studentId: "both" }).run();
  db.insert(s.gameManagers).values({ gameId: val.id, studentId: "both" }).run();
  db.insert(s.links)
    .values([
      { discordUserId: "u1", studentId: "player" },
      { discordUserId: "u2", studentId: "both" },
      { discordUserId: "u3", studentId: "ext" },
    ])
    .run();

  const data = loadSyncData(db);
  deepStrictEqual(data.links.get("u3"), "ext");
  deepStrictEqual(data.staffRole, null);
  deepStrictEqual([...data.managed].toSorted(), ["P", "d1", "g1", "g2", "m1", "m2", "t1"]);
  deepStrictEqual(data.stateFor("player"), {
    participant: {
      games: [{ emoji: "🔫", gameId: val.id, roleId: "g1", teamRoleId: "t1" }],
      nickname: "กันต์",
    },
    staff: null,
    studentId: "player",
  });
  deepStrictEqual(data.stateFor("both"), {
    participant: {
      games: [{ emoji: "🍗", gameId: rov.id, roleId: "g2", teamRoleId: null }],
      nickname: "ผู้เล่น",
    },
    staff: {
      departmentRoleIds: ["d1"],
      managed: [{ emoji: "🔫", gameId: val.id, managerRoleId: "m1" }],
      nickname: "บี",
    },
    studentId: "both",
  });
  deepStrictEqual(data.stateFor("ext"), { participant: null, staff: null, studentId: "ext" });

  db.$client.close();
  console.log("member-state self-check passed");
}
