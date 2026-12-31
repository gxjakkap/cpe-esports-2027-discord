// The /link checks and the /unlink and /participant remove previews. No DB import, so tests can
// load it. Design: docs/feature/15-link-commands/requirement.md.
import { plural } from "./game-rules.js";

export interface LinkFacts {
  userId: string;
  isBot: boolean;
  /** Trimmed. */
  studentId: string;
  inRoster: boolean;
  /** The student ID `userId` is linked to, if any. */
  userLink: string | null;
  /** The Discord user `studentId` is linked to, if any. */
  studentLink: string | null;
}

/** `same` when the pair is already linked: not an error, the caller only resyncs. */
export function checkLink(f: LinkFacts): { error: string } | { same: boolean } {
  if (f.isBot) {
    return { error: "Bots can't be linked." };
  }
  if (!f.inRoster) {
    return { error: `${f.studentId} isn't in the participant or staff roster.` };
  }
  if (f.userLink === f.studentId) {
    return { same: true };
  }
  if (f.userLink !== null) {
    return { error: `<@${f.userId}> is already linked to ${f.userLink}. Run /unlink first.` };
  }
  if (f.studentLink !== null) {
    return { error: `${f.studentId} is already linked to <@${f.studentLink}>. Run /unlink first.` };
  }
  return { same: false };
}

/** The `/unlink` preview. Confirm compares it as a string, so keep its order stable. */
export function formatUnlinkPreview(p: {
  userId: string;
  studentId: string;
  /** The managed roles the member holds, or null if they aren't in the server. */
  roleIds: string[] | null;
}): string {
  const head = `**Unlink <@${p.userId}> from ${p.studentId}**`;
  const body =
    p.roleIds === null
      ? ["Not in the server: only the link is deleted."]
      : [
          `Roles removed: ${p.roleIds.length === 0 ? "none" : p.roleIds.map((id) => `<@&${id}>`).join(", ")}`,
          "Nickname cleared.",
        ];
  return [head, "", ...body, "Roster rows stay; the ID can be linked again."].join("\n");
}

/** The `/participant remove` preview. Confirm compares it as a string, so keep its order stable. */
export function formatRemovePreview(p: {
  studentId: string;
  nickname: string;
  game: { slug: string; name: string; emoji: string };
  teamName: string | null;
  userId: string | null;
  /** Games the student plays, this one included. */
  gameCount: number;
}): string {
  const { game } = p;
  return [
    `**Remove ${p.studentId} (${p.nickname}) from ${game.emoji} ${game.name} (\`${game.slug}\`)**`,
    "",
    `Team: ${p.teamName ?? "none"}`,
    p.userId === null ? "Not linked." : `Linked member <@${p.userId}> is resynced.`,
    p.gameCount <= 1
      ? "Last game: the student is removed from the participant roster too."
      : `Stays in ${plural(p.gameCount - 1, "other game")}.`,
  ].join("\n");
}
