// Preview and report text for departments. No DB import, so tests can load it.
// Design: docs/feature/9-departments/requirement.md.
import { plural } from "./game-rules.js";

export interface DepartmentFootprint {
  department: { slug: string; name: string; barred: boolean; roleId: string; roleOwned: boolean };
  staffRows: number;
  /** Linked members in the department: resynced after the delete. */
  syncUserIds: string[];
  /** Members holding a linked department role; 0 when the bot owns the role. */
  roleHolders: number;
}

/** The `/department delete` preview. Confirm compares it as a string, so keep its order stable. */
export function formatDeletePreview(f: DepartmentFootprint): string {
  const { department: d } = f;
  return [
    `**Delete department ${d.name} (\`${d.slug}\`)**${d.barred ? ", barred" : ""}`,
    "",
    d.roleOwned
      ? `Role deleted: <@&${d.roleId}>`
      : `Role unlinked, not deleted: <@&${d.roleId}>, removed from ${plural(f.roleHolders, "member")}`,
    `Removed: ${plural(f.staffRows, "staff row")}`,
    `Resynced: ${plural(f.syncUserIds.length, "linked member")}`,
  ].join("\n");
}

/** A student in a department who is also in the participant roster. */
export interface Overlap {
  studentId: string;
  nickname: string;
  /** Creation order. */
  games: { emoji: string; name: string }[];
  discordUserId: string | null;
}

/** What `/department edit` reports after turning `barred` on. */
export function formatOverlaps(departmentName: string, overlaps: Overlap[]): string {
  if (overlaps.length === 0) {
    return `No one in **${departmentName}** is also in the participant roster.`;
  }
  return [
    `${plural(overlaps.length, "student")} in **${departmentName}** ${overlaps.length === 1 ? "is" : "are"} also in the participant roster, which barred doesn't allow. Nobody was removed:`,
    ...overlaps.map((o) => {
      const games = o.games.map((g) => `${g.emoji} ${g.name}`).join(", ") || "no games";
      const link = o.discordUserId === null ? "not linked" : `<@${o.discordUserId}>`;
      return `- \`${o.studentId}\` ${o.nickname}: ${games} (${link})`;
    }),
  ].join("\n");
}
