// Input rules, Discord names and the delete preview for games. No DB import, so tests can load it.
// Design: docs/feature/8-game-commands/requirement.md.

export type Parsed = { value: string } | { error: string };

const NAME_MAX = 80;
const SLUG = /^[a-z0-9-]{1,20}$/;
// One RGI emoji: a custom emoji (`<:x:id>`), text or two emojis fail. Nicknames can't hold custom
// emoji.
const EMOJI = /^\p{RGI_Emoji}$/v;

export function parseName(raw: string): Parsed {
  const value = raw.trim();
  return value.length >= 1 && value.length <= NAME_MAX
    ? { value }
    : { error: `The name must be 1–${NAME_MAX} characters.` };
}

export function parseSlug(raw: string): Parsed {
  const value = raw.trim();
  return SLUG.test(value)
    ? { value }
    : { error: "The slug must be 1–20 characters of `a-z`, `0-9` and `-`." };
}

export function parseEmoji(raw: string): Parsed {
  const value = raw.trim();
  return EMOJI.test(value)
    ? { value }
    : { error: "The emoji must be exactly one unicode emoji, not a custom server emoji." };
}

/** Position 1 is the main category; 2, 3… are the overflow ones. */
export function categoryName(emoji: string, name: string, position: number): string {
  return position === 1 ? `${emoji} ${name}` : `${emoji} ${name} (${position})`;
}

export function managerRoleName(slug: string): string {
  return `[${slug}] Manager`;
}

/**
 * Rejects a role the bot can't link to a game or department. `inUse`: the DB or a base setting
 * already uses it.
 */
export function linkedRoleProblem(
  guildId: string,
  role: { id: string; name: string; managed: boolean; editable: boolean },
  inUse: boolean,
  kind: "game" | "department" = "game",
): string | null {
  if (role.id === guildId) {
    return `\`@everyone\` can't be a ${kind} role.`;
  }
  if (role.managed) {
    return `**${role.name}** is managed by a bot or an integration, so it can't be a ${kind} role.`;
  }
  if (!role.editable) {
    return `**${role.name}** is at or above the bot's highest role, so the bot can't assign it.`;
  }
  if (inUse) {
    return `**${role.name}** is already used by the bot for another game, team, department or base role.`;
  }
  return null;
}

export interface GameFootprint {
  game: {
    slug: string;
    name: string;
    emoji: string;
    roleId: string;
    roleOwned: boolean;
    managerRoleId: string;
  };
  /** Ordered by position. */
  categoryIds: string[];
  teams: { name: string; roleId: string; textChannelId: string; voiceChannelId: string }[];
  participantRows: number;
  managerRows: number;
  /** Linked members who play or manage the game: resynced after the delete. */
  syncUserIds: string[];
  /** Members holding a linked game role; 0 when the bot owns the role. */
  roleHolders: number;
  /** Channels in the game's categories that aren't team channels. */
  strayChannelIds: string[];
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The `/game delete` preview. Confirm compares it as a string, so keep its order stable. */
export function formatDeletePreview(f: GameFootprint): string {
  const { game } = f;
  const lines = [`**Delete game ${game.emoji} ${game.name} (\`${game.slug}\`)**`];

  lines.push("", `Teams deleted, with their role and channels (${f.teams.length}):`);
  for (const team of f.teams) {
    lines.push(
      `- ${team.name}: <@&${team.roleId}>, <#${team.textChannelId}>, <#${team.voiceChannelId}>`,
    );
  }
  if (f.teams.length === 0) {
    lines.push("- none");
  }

  lines.push(
    "",
    `Categories deleted (${f.categoryIds.length}): ${f.categoryIds.map((id) => `<#${id}>`).join(", ") || "none"}`,
  );
  const deletedRoles = [game.managerRoleId, ...(game.roleOwned ? [game.roleId] : [])];
  lines.push(`Roles deleted: ${deletedRoles.map((id) => `<@&${id}>`).join(", ")}`);
  if (!game.roleOwned) {
    lines.push(
      `Role unlinked, not deleted: <@&${game.roleId}>, removed from ${plural(f.roleHolders, "member")}`,
    );
  }

  lines.push(
    "",
    `Removed: ${plural(f.participantRows, "participant row")}, ${plural(f.managerRows, "manager assignment")}`,
    `Resynced: ${plural(f.syncUserIds.length, "linked member")}`,
  );
  if (f.strayChannelIds.length > 0) {
    lines.push(
      "",
      `Kept, left without a category (${f.strayChannelIds.length}): ${f.strayChannelIds.map((id) => `<#${id}>`).join(", ")}`,
    );
  }
  return lines.join("\n");
}

/** `{emoji} **{name}**`, as the `/game mgr` replies name a game. */
export const gameLabel = (game: { emoji: string; name: string }) =>
  `${game.emoji} **${game.name}**`;

/** The linked student behind a `/game mgr` user, and how they relate to the game. */
export interface ManagerTarget {
  studentId: string;
  isStaff: boolean;
  plays: boolean;
  manages: boolean;
}

/**
 * `target` is null when the user isn't linked. `same` when they already manage the game: not an
 * error, the caller only resyncs. Design: docs/feature/16-game-managers/requirement.md.
 */
export function checkAssign(
  userId: string,
  game: string,
  target: ManagerTarget | null,
): { error: string } | { same: boolean; studentId: string } {
  if (target === null) {
    return { error: `<@${userId}> isn't linked.` };
  }
  const who = `<@${userId}> (${target.studentId})`;
  if (!target.isStaff) {
    return { error: `${who} isn't in the staff roster.` };
  }
  if (target.plays) {
    return { error: `${who} plays ${game}, so can't manage it.` };
  }
  return { same: target.manages, studentId: target.studentId };
}

export function checkUnassign(
  userId: string,
  game: string,
  target: ManagerTarget | null,
): { error: string } | { studentId: string } {
  if (target === null) {
    return { error: `<@${userId}> isn't linked.` };
  }
  return target.manages
    ? { studentId: target.studentId }
    : { error: `<@${userId}> (${target.studentId}) doesn't manage ${game}.` };
}
