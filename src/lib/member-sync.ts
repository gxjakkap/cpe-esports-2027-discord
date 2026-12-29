// Works out and applies the roles and nickname a linked member should have. No DB import, so tests
// can load it; the loader is member-state.ts. Design: docs/feature/7-member-sync/requirement.md.
import type { GuildMember } from "discord.js";
import { type BestEffortStep, runBestEffort } from "./best-effort.js";
import { buildNickname } from "./nickname.js";
import { missingSettingMessage } from "./settings-keys.js";

export interface MemberState {
  studentId: string;
  participant: {
    nickname: string;
    games: { gameId: number; emoji: string; roleId: string; teamRoleId: string | null }[];
  } | null;
  staff: {
    nickname: string;
    departmentRoleIds: string[];
    managed: { gameId: number; emoji: string; managerRoleId: string }[];
  } | null;
}

export interface SyncRoles {
  /** Every role the DB knows about, base roles included. */
  managed: ReadonlySet<string>;
  participantRole: string | null;
  staffRole: string | null;
  /** Roles that exist in the guild right now. */
  guildRoleIds: ReadonlySet<string>;
}

export interface SyncPlan {
  add: string[];
  remove: string[];
  /** The nickname to set, or null to leave it as it is. */
  nickname: string | null;
  warnings: string[];
}

export function planSync(
  state: MemberState,
  roles: SyncRoles,
  current: { roleIds: Iterable<string>; nickname: string | null },
): SyncPlan {
  const warnings = new Set<string>();
  const wanted = new Set<string>();
  const want = (roleId: string) => {
    if (roles.guildRoleIds.has(roleId)) {
      wanted.add(roleId);
    } else {
      warnings.add(`Role \`${roleId}\` is in the database but no longer exists in the server.`);
    }
  };

  const { participant, staff } = state;
  if (participant !== null) {
    if (roles.participantRole === null) {
      warnings.add(missingSettingMessage("participantRole"));
    } else {
      want(roles.participantRole);
    }
    for (const game of participant.games) {
      want(game.roleId);
      if (game.teamRoleId !== null) {
        want(game.teamRoleId);
      }
    }
  }
  if (staff !== null) {
    if (roles.staffRole === null) {
      warnings.add(missingSettingMessage("staffRole"));
    } else {
      want(roles.staffRole);
    }
    for (const roleId of staff.departmentRoleIds) {
      want(roleId);
    }
    for (const game of staff.managed) {
      want(game.managerRoleId);
    }
  }

  const held = new Set(current.roleIds);
  // Staff format wins for a member in both rosters.
  let nickname: string | null = null;
  if (staff !== null) {
    const { managed: games, nickname: name } = staff;
    nickname = buildNickname({ games, nickname: name, staff: true, studentId: state.studentId });
  } else if (participant !== null) {
    const { games, nickname: name } = participant;
    nickname = buildNickname({ games, nickname: name, staff: false, studentId: state.studentId });
  }

  return {
    add: [...wanted].filter((roleId) => !held.has(roleId)),
    nickname: nickname === current.nickname ? null : nickname,
    remove: [...held].filter((roleId) => roles.managed.has(roleId) && !wanted.has(roleId)),
    warnings: [...warnings],
  };
}

export function isNoop(plan: SyncPlan): boolean {
  return plan.add.length === 0 && plan.remove.length === 0 && plan.nickname === null;
}

/** Applies a plan, attempting every call even if one fails; returns the labels of failed calls. */
export async function applySync(member: GuildMember, plan: SyncPlan): Promise<string[]> {
  const who = `<@${member.id}>`;
  const roleList = (ids: string[]) => ids.map((roleId) => `<@&${roleId}>`).join(", ");
  const steps: BestEffortStep[] = [];
  if (plan.add.length > 0) {
    steps.push({
      label: `add ${roleList(plan.add)} to ${who}`,
      run: async () => {
        await member.roles.add(plan.add, "Member sync");
      },
    });
  }
  if (plan.remove.length > 0) {
    steps.push({
      label: `remove ${roleList(plan.remove)} from ${who}`,
      run: async () => {
        await member.roles.remove(plan.remove, "Member sync");
      },
    });
  }
  const { nickname } = plan;
  if (nickname !== null) {
    steps.push({
      label: `set nickname of ${who} to "${nickname}"`,
      run: async () => {
        await member.setNickname(nickname, "Member sync");
      },
    });
  }
  return await runBestEffort(steps);
}
