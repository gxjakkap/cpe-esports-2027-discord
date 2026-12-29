import { describe, expect, it } from "vitest";

import { type MemberState, type SyncRoles, isNoop, planSync } from "../lib/member-sync";

// Role ids: P/S base roles, g1/g2 game roles, t1 team, m1/m2 manager roles, d1 department.
const roles: SyncRoles = {
  guildRoleIds: new Set(["P", "S", "g1", "g2", "t1", "m1", "m2", "d1", "other"]),
  managed: new Set(["P", "S", "g1", "g2", "t1", "m1", "m2", "d1"]),
  participantRole: "P",
  staffRole: "S",
};

const participant: MemberState = {
  participant: {
    games: [
      { emoji: "🍗", gameId: 2, roleId: "g2", teamRoleId: null },
      { emoji: "🔫", gameId: 1, roleId: "g1", teamRoleId: "t1" },
    ],
    nickname: "กันต์",
  },
  staff: null,
  studentId: "67070501001",
};

const staffOnly: MemberState = {
  participant: null,
  staff: {
    departmentRoleIds: ["d1"],
    managed: [{ emoji: "🔫", gameId: 1, managerRoleId: "m1" }],
    nickname: "บี",
  },
  studentId: "66070501002",
};

describe(planSync, () => {
  it("adds the wanted roles and sets the participant nickname", () => {
    const plan = planSync(participant, roles, { nickname: null, roleIds: [] });

    expect(plan.add.toSorted()).toStrictEqual(["P", "g1", "g2", "t1"]);
    expect(plan.remove).toStrictEqual([]);
    expect(plan.nickname).toBe("กันต์ 38 🔫🍗");
    expect(plan.warnings).toStrictEqual([]);
  });

  it("removes stale managed roles and never touches unmanaged ones", () => {
    const plan = planSync(participant, roles, {
      nickname: "กันต์ 38 🔫🍗",
      roleIds: ["P", "g1", "g2", "t1", "m2", "S", "other"],
    });

    expect(plan.add).toStrictEqual([]);
    expect(plan.remove.toSorted()).toStrictEqual(["S", "m2"]);
    expect(plan.nickname).toBeNull();
  });

  it("is a no-op for a member who already matches", () => {
    const plan = planSync(staffOnly, roles, {
      nickname: "[Staff] บี 37 🔫",
      roleIds: ["S", "d1", "m1", "other"],
    });

    expect(isNoop(plan)).toBe(true);
  });

  it("gives a member in both rosters both role sets and the staff nickname", () => {
    const both: MemberState = { ...participant, staff: staffOnly.staff };
    const plan = planSync(both, roles, { nickname: "old", roleIds: [] });

    expect(plan.add.toSorted()).toStrictEqual(["P", "S", "d1", "g1", "g2", "m1", "t1"]);
    expect(plan.nickname).toBe("[Staff] บี 38 🔫");
  });

  it("strips every managed role and leaves the nickname for a member in neither roster", () => {
    const plan = planSync({ participant: null, staff: null, studentId: "EXT-1" }, roles, {
      nickname: "whatever",
      roleIds: ["P", "g1", "other"],
    });

    expect(plan.add).toStrictEqual([]);
    expect(plan.remove.toSorted()).toStrictEqual(["P", "g1"]);
    expect(plan.nickname).toBeNull();
  });

  it("warns and skips an unset base role or a role missing from the server", () => {
    const plan = planSync(
      participant,
      { ...roles, guildRoleIds: new Set(["g2", "t1"]), participantRole: null },
      { nickname: null, roleIds: [] },
    );

    expect(plan.add.toSorted()).toStrictEqual(["g2", "t1"]);
    expect(plan.warnings).toHaveLength(2);
    expect(plan.warnings[0]).toContain("participantRole");
    expect(plan.warnings[1]).toContain("g1");
  });
});
