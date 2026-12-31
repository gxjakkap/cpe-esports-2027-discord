// Reply text for /lookup and /unverified. No DB import, so tests can load it.
// Design: docs/feature/17-admin-reads/requirement.md.
import { plural } from "./game-rules.js";

/** Failed alumni attempts at which a Discord account is locked out until `/alumni unlock`. */
export const ALUMNI_MAX_ATTEMPTS = 5;

export interface StudentRecord {
  participant: {
    nickname: string;
    alumni: boolean;
    /** Creation order. */
    games: {
      emoji: string;
      name: string;
      team: string | null;
      inGameName: string;
      inGameIdentifier: string;
    }[];
  } | null;
  staff: {
    nickname: string;
    departments: { name: string; barred: boolean }[];
    managed: { emoji: string; name: string }[];
  } | null;
}

export interface Lookup {
  studentId: string;
  record: StudentRecord;
  link: { userId: string; inServer: boolean } | null;
  /** Of the linked or given account; 0 when there is none. */
  failedAttempts: number;
}

function attemptsLine(failed: number): string[] {
  if (failed === 0) {
    return [];
  }
  return [`Alumni attempts: ${failed} failed${failed >= ALUMNI_MAX_ATTEMPTS ? ", locked" : ""}`];
}

const list = (items: string[]) => (items.length === 0 ? "none" : items.join(", "));

export function formatLookup({ studentId, record, link, failedAttempts }: Lookup): string {
  const { participant: p, staff: st } = record;
  if (p === null && st === null && link === null) {
    return `No record for student ID \`${studentId}\`.`;
  }

  const lines = [
    `**Student ID \`${studentId}\`**`,
    `Link: ${link === null ? "not linked" : `<@${link.userId}>, ${link.inServer ? "in server" : "left the server"}`}`,
    ...attemptsLine(failedAttempts),
  ];
  if (p === null && st === null) {
    lines.push("Not on either roster");
    return lines.join("\n");
  }

  lines.push("");
  if (p === null) {
    lines.push("Not on the participant roster");
  } else {
    lines.push(`**Participant**: ${p.nickname}, alumni: ${p.alumni ? "yes" : "no"}`);
    lines.push(
      ...p.games.map(
        (g) =>
          `- ${g.emoji} ${g.name}: ${g.team === null ? "no team" : `team ${g.team}`}, ${g.inGameName} · ${g.inGameIdentifier}`,
      ),
    );
  }
  lines.push("");
  if (st === null) {
    lines.push("Not on the staff roster");
  } else {
    lines.push(
      `**Staff**: ${st.nickname}`,
      `- Departments: ${list(st.departments.map((d) => (d.barred ? `${d.name} (barred)` : d.name)))}`,
      `- Manages: ${list(st.managed.map((g) => `${g.emoji} ${g.name}`))}`,
    );
  }
  return lines.join("\n");
}

/** `/lookup user` for an account with no link. */
export function formatUnlinkedUser(userId: string, failedAttempts: number): string {
  return [`<@${userId}> isn't linked to a student ID.`, ...attemptsLine(failedAttempts)].join("\n");
}

export interface UnverifiedPlayer {
  studentId: string;
  nickname: string;
  gameId: number;
  gameEmoji: string;
  gameName: string;
  team: string | null;
}

export interface UnverifiedStaff {
  studentId: string;
  nickname: string;
  /** Null for staff in no department. */
  departmentId: number | null;
  departmentName: string | null;
}

const playerLine = (p: UnverifiedPlayer) =>
  `- \`${p.studentId}\` ${p.nickname} (${p.team === null ? "no team" : `team ${p.team}`})`;

/** `/unverified game`: `players` are that game's unlinked players, `total` all of its players. */
export function formatUnverifiedGame(
  game: { emoji: string; name: string },
  players: UnverifiedPlayer[],
  total: number,
): string {
  if (players.length === 0) {
    return `Everyone in ${game.emoji} ${game.name} is verified.`;
  }
  return [
    `**${game.emoji} ${game.name}: ${players.length} of ${plural(total, "player")} unverified**`,
    ...players.map(playerLine),
  ].join("\n");
}

/**
 * `/unverified` with no game. Expects players sorted by game creation then student ID, and staff
 * by department creation (no department last) then student ID; groups keep that order.
 */
export function formatUnverifiedAll(players: UnverifiedPlayer[], staff: UnverifiedStaff[]): string {
  const students = new Set([...players, ...staff].map((row) => row.studentId));
  if (students.size === 0) {
    return "Everyone on the roster is verified.";
  }
  const lines = [`**${plural(students.size, "unverified student")}**`];
  for (const rows of Map.groupBy(players, (p) => p.gameId).values()) {
    lines.push("", `**${rows[0]!.gameEmoji} ${rows[0]!.gameName}**`, ...rows.map(playerLine));
  }
  for (const rows of Map.groupBy(staff, (m) => m.departmentId).values()) {
    lines.push(
      "",
      `**Staff: ${rows[0]!.departmentName ?? "No department"}**`,
      ...rows.map((m) => `- \`${m.studentId}\` ${m.nickname}`),
    );
  }
  return lines.join("\n");
}
