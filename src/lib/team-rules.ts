// Names, category choice, and the delete preview and list text for teams. No DB import, so tests
// can load it. Design: docs/feature/10-team-commands/requirement.md.
import { type Parsed, plural } from "./game-rules.js";

// `[{slug}] ` takes up to 23 of a role name's 100 characters.
const NAME_MAX = 77;
const CATEGORY_LIMIT = 50;
// A team's text and voice channels go in the same category.
const CHANNELS_PER_TEAM = 2;

export function parseTeamName(raw: string): Parsed {
  const value = raw.trim();
  return value.length >= 1 && value.length <= NAME_MAX
    ? { value }
    : { error: `The team name must be 1–${NAME_MAX} characters.` };
}

/** The text channel name: lowercased, each run of whitespace turned into `-`. */
export function teamSlug(name: string): string {
  return name.trim().toLowerCase().replaceAll(/\s+/gu, "-");
}

export function teamRoleName(gameSlug: string, name: string): string {
  return `[${gameSlug}] ${name}`;
}

/** The first category position with room for a team, or the next position if all are full. */
export function pickCategory(categories: { position: number; children: number }[]): number {
  const roomy = categories.find((c) => c.children <= CATEGORY_LIMIT - CHANNELS_PER_TEAM);
  return roomy?.position ?? Math.max(0, ...categories.map((c) => c.position)) + 1;
}

export interface TeamFootprint {
  game: { slug: string; name: string; emoji: string };
  team: { name: string; roleId: string; textChannelId: string; voiceChannelId: string };
  /** Participant rows that lose the team. */
  teamRows: number;
}

/** The `/team delete` preview. Confirm compares it as a string, so keep its order stable. */
export function formatDeletePreview({ game, team, teamRows }: TeamFootprint): string {
  return [
    `**Delete team ${team.name} from ${game.emoji} ${game.name} (\`${game.slug}\`)**`,
    "",
    `Role deleted: <@&${team.roleId}>`,
    `Channels deleted: <#${team.textChannelId}>, <#${team.voiceChannelId}>`,
    `Team cleared from ${plural(teamRows, "participant row")}; they stay in the game.`,
  ].join("\n");
}

export interface ListedMember {
  studentId: string;
  nickname: string;
  inGameName: string;
  inGameIdentifier: string;
  teamId: number | null;
  /** The linked Discord user, or null if unverified. */
  userId: string | null;
}

/** The `/team list` lines: teams in the given order, then players with no team. */
export function formatTeamList(
  game: { slug: string; name: string; emoji: string },
  teams: { id: number; name: string; roleId: string; textChannelId: string }[],
  members: ListedMember[],
): string[] {
  const byTeam = Map.groupBy(
    members.toSorted((a, b) => a.studentId.localeCompare(b.studentId)),
    (m) => m.teamId,
  );
  const memberLines = (list: ListedMember[] = []) =>
    list.length === 0
      ? ["- no members"]
      : list.map(
          (m) =>
            `- ${m.studentId} ${m.nickname} (${m.inGameName} · ${m.inGameIdentifier}) ${m.userId === null ? "unverified" : `<@${m.userId}>`}`,
        );
  const verified = members.filter((m) => m.userId !== null).length;

  const lines = [
    `**${game.emoji} ${game.name} (\`${game.slug}\`): ${plural(teams.length, "team")}**`,
    `${verified} of ${plural(members.length, "player")} verified`,
  ];
  for (const team of teams) {
    lines.push(
      "",
      `**${team.name}** <@&${team.roleId}> <#${team.textChannelId}>`,
      ...memberLines(byTeam.get(team.id)),
    );
  }
  const teamless = byTeam.get(null);
  if (teamless !== undefined) {
    lines.push("", "**No team**", ...memberLines(teamless));
  }
  return lines;
}
