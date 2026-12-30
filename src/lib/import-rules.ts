// Validates roster CSVs and works out what an import changes. Pure: the store hands in plain data,
// so tests can load it. Design: docs/feature/11-csv-import/requirement.md.
import type { CsvRecord } from "./csv.js";
import { plural } from "./game-rules.js";
import { NICKNAME_LIMIT } from "./nickname.js";
import { parseTeamName } from "./team-rules.js";

export type Roster = "participants" | "staff";

export interface LineError {
  line: number;
  message: string;
}

export const PARTICIPANT_COLUMNS = [
  "student_id",
  "nickname",
  "alumni",
  "secret",
  "game_slug",
  "team_name",
  "in_game_name",
  "in_game_identifier",
] as const;
export const STAFF_COLUMNS = ["student_id", "nickname", "department_slug"] as const;

const IN_GAME_MAX = 64;
const ERROR_LIMIT = 50;

type Values<C extends string> = { line: number; values: Record<C, string> };

/** Maps each record to its columns by the header, trimmed. Extra columns are ignored. */
function readTable<C extends string>(
  records: CsvRecord[],
  columns: readonly C[],
): { rows: Values<C>[]; errors: LineError[] } {
  const [header, ...body] = records;
  if (header === undefined) {
    return { errors: [{ line: 1, message: "the file is empty." }], rows: [] };
  }
  const names = header.fields.map((name) => name.trim());
  const errors: LineError[] = [];
  const index = new Map<C, number>();
  for (const column of columns) {
    const at = names.indexOf(column);
    if (at === -1) {
      errors.push({ line: header.line, message: `missing column \`${column}\`.` });
    } else if (names.includes(column, at + 1)) {
      errors.push({ line: header.line, message: `column \`${column}\` appears twice.` });
    } else {
      index.set(column, at);
    }
  }
  if (errors.length === 0 && body.length === 0) {
    errors.push({ line: header.line, message: "no rows after the header." });
  }
  if (errors.length > 0) {
    return { errors, rows: [] };
  }

  const rows: Values<C>[] = [];
  for (const { fields, line } of body) {
    if (fields.length === names.length) {
      const values = Object.fromEntries(columns.map((c) => [c, fields[index.get(c)!]!.trim()]));
      rows.push({ line, values: values as Record<C, string> });
    } else {
      errors.push({ line, message: `expected ${names.length} fields, found ${fields.length}.` });
    }
  }
  return { errors, rows };
}

const byLine = (errors: LineError[]) => errors.toSorted((a, b) => a.line - b.line);
const where = (line: number | null) => (line === null ? "already stored" : `line ${line}`);

export interface StoredRow {
  teamName: string | null;
  inGameName: string;
  inGameIdentifier: string;
}

/** What the participant import checks against, read from the database. */
export interface ParticipantContext {
  games: Map<string, { id: number; emoji: string; name: string }>;
  /** Stored team names, by game ID. */
  teams: Map<number, string[]>;
  participants: Map<string, { nickname: string; alumni: boolean }>;
  /** Stored (student, game) rows, by game ID, then student ID. */
  rows: Map<number, Map<string, StoredRow>>;
  /** Staff in a barred department → that department's name. */
  barredStaff: Map<string, string>;
  /** Staff member → IDs of the games they manage. */
  managed: Map<string, Set<number>>;
  /** Student ID → linked Discord user ID. */
  links: Map<string, string>;
}

export interface ParticipantRow {
  line: number;
  studentId: string;
  nickname: string;
  alumni: boolean;
  /** Null when blank: an alumni keeps the stored hash. */
  secret: string | null;
  gameId: number;
  teamName: string;
  inGameName: string;
  inGameIdentifier: string;
}

function checkParticipantRow(
  { line, values: v }: Values<(typeof PARTICIPANT_COLUMNS)[number]>,
  ctx: ParticipantContext,
): { errors: string[]; row: ParticipantRow | null } {
  const errors = PARTICIPANT_COLUMNS.filter((c) => c !== "secret" && v[c] === "").map(
    (c) => `\`${c}\` is empty.`,
  );
  const alumni = v.alumni.toLowerCase();
  if (v.alumni !== "" && alumni !== "true" && alumni !== "false") {
    errors.push("`alumni` must be `true` or `false`.");
  }
  if (v.nickname.length > NICKNAME_LIMIT) {
    errors.push(`\`nickname\` must be at most ${NICKNAME_LIMIT} characters.`);
  }
  for (const column of ["in_game_name", "in_game_identifier"] as const) {
    if (v[column].length > IN_GAME_MAX) {
      errors.push(`\`${column}\` must be at most ${IN_GAME_MAX} characters.`);
    }
  }
  const team = parseTeamName(v.team_name);
  if (v.team_name !== "" && "error" in team) {
    errors.push(team.error);
  }
  const game = ctx.games.get(v.game_slug);
  if (v.game_slug !== "" && game === undefined) {
    errors.push(`no game with slug \`${v.game_slug}\`.`);
  }
  if (alumni === "true" && v.secret === "" && ctx.participants.get(v.student_id)?.alumni !== true) {
    errors.push("`alumni` is true but `secret` is empty.");
  }
  if (alumni === "false" && v.secret !== "") {
    errors.push("`secret` is set but `alumni` is false.");
  }
  const barred = ctx.barredStaff.get(v.student_id);
  if (barred !== undefined) {
    errors.push(`${v.student_id} is staff in ${barred}, a barred department.`);
  }
  if (game !== undefined && ctx.managed.get(v.student_id)?.has(game.id) === true) {
    errors.push(`${v.student_id} manages ${game.name}, so can't play it.`);
  }

  if (errors.length > 0 || game === undefined) {
    return { errors, row: null };
  }
  return {
    errors,
    row: {
      alumni: alumni === "true",
      gameId: game.id,
      inGameIdentifier: v.in_game_identifier,
      inGameName: v.in_game_name,
      line,
      nickname: v.nickname,
      secret: v.secret === "" ? null : v.secret,
      studentId: v.student_id,
      teamName: v.team_name,
    },
  };
}

/** Errors between rows, and against stored rows. Runs on rows that passed the row checks. */
function crossCheckParticipants(rows: ParticipantRow[], ctx: ParticipantContext): LineError[] {
  const errors: LineError[] = [];
  const key = (studentId: string, gameId: number) => `${studentId}\u0000${gameId}`;

  const seen = new Map<string, number>();
  const firstOf = new Map<string, ParticipantRow>();
  for (const row of rows) {
    const k = key(row.studentId, row.gameId);
    const duplicate = seen.get(k);
    if (duplicate === undefined) {
      seen.set(k, row.line);
    } else {
      errors.push({ line: row.line, message: `same student and game as line ${duplicate}.` });
    }
    const first = firstOf.get(row.studentId);
    if (first === undefined) {
      firstOf.set(row.studentId, row);
      continue;
    }
    for (const field of ["nickname", "alumni", "secret"] as const) {
      if (first[field] !== row[field]) {
        errors.push({ line: row.line, message: `\`${field}\` differs from line ${first.line}.` });
      }
    }
  }

  // Per game, lowercased name → the first spelling seen (stored first, then the file).
  const teamNames = new Map<number, Map<string, { name: string; line: number | null }>>();
  // Per game, lowercased identifier → who holds it. A stored row the file replaces doesn't count.
  const identifiers = new Map<number, Map<string, { studentId: string; line: number | null }>>();
  for (const row of rows) {
    let names = teamNames.get(row.gameId);
    if (names === undefined) {
      names = new Map();
      for (const name of ctx.teams.get(row.gameId) ?? []) {
        names.set(name.toLowerCase(), { line: null, name });
      }
      teamNames.set(row.gameId, names);
    }
    const known = names.get(row.teamName.toLowerCase());
    if (known === undefined) {
      names.set(row.teamName.toLowerCase(), { line: row.line, name: row.teamName });
    } else if (known.name !== row.teamName) {
      errors.push({
        line: row.line,
        message: `team "${row.teamName}" differs only in case from "${known.name}" (${where(known.line)}).`,
      });
    }

    let ids = identifiers.get(row.gameId);
    if (ids === undefined) {
      ids = new Map();
      for (const [studentId, stored] of ctx.rows.get(row.gameId) ?? []) {
        if (stored.inGameIdentifier !== "" && !seen.has(key(studentId, row.gameId))) {
          ids.set(stored.inGameIdentifier.toLowerCase(), { line: null, studentId });
        }
      }
      identifiers.set(row.gameId, ids);
    }
    const holder = ids.get(row.inGameIdentifier.toLowerCase());
    if (holder === undefined) {
      ids.set(row.inGameIdentifier.toLowerCase(), { line: row.line, studentId: row.studentId });
    } else if (holder.studentId !== row.studentId) {
      const by =
        holder.line === null ? `${holder.studentId}, already stored` : `line ${holder.line}`;
      errors.push({
        line: row.line,
        message: `\`in_game_identifier\` "${row.inGameIdentifier}" is already used in this game (${by}).`,
      });
    }
  }
  return errors;
}

export function validateParticipants(
  records: CsvRecord[],
  ctx: ParticipantContext,
): { errors: LineError[] } | { rows: ParticipantRow[] } {
  const table = readTable(records, PARTICIPANT_COLUMNS);
  const errors = [...table.errors];
  const rows: ParticipantRow[] = [];
  for (const values of table.rows) {
    const checked = checkParticipantRow(values, ctx);
    errors.push(...checked.errors.map((message) => ({ line: values.line, message })));
    if (checked.row !== null) {
      rows.push(checked.row);
    }
  }
  errors.push(...crossCheckParticipants(rows, ctx));
  return errors.length > 0 ? { errors: byLine(errors) } : { rows };
}

/** What an import changes, for the preview and the run. */
export interface ImportDiff {
  rows: number;
  students: number;
  added: number;
  updated: number;
  unchanged: number;
  /** In file order; participants only. */
  newTeams: { gameId: number; name: string }[];
  /** Linked members with an added or updated row, sorted. */
  resyncUserIds: string[];
}

function resyncFor(changed: Set<string>, links: Map<string, string>): string[] {
  return [...changed]
    .map((studentId) => links.get(studentId))
    .filter((userId) => userId !== undefined)
    .toSorted();
}

/** `secretUnchanged`: students whose given secret matches the stored hash. */
export function diffParticipants(
  rows: ParticipantRow[],
  ctx: ParticipantContext,
  secretUnchanged: ReadonlySet<string>,
): ImportDiff {
  const changed = new Set<string>();
  let added = 0;
  let updated = 0;
  const newTeams: ImportDiff["newTeams"] = [];
  const planned = new Set<string>();
  for (const row of rows) {
    const stored = ctx.rows.get(row.gameId)?.get(row.studentId);
    const student = ctx.participants.get(row.studentId);
    if (stored === undefined) {
      added += 1;
      changed.add(row.studentId);
    } else if (
      stored.teamName !== row.teamName ||
      stored.inGameName !== row.inGameName ||
      stored.inGameIdentifier !== row.inGameIdentifier ||
      student?.nickname !== row.nickname ||
      student.alumni !== row.alumni ||
      (row.secret !== null && !secretUnchanged.has(row.studentId))
    ) {
      updated += 1;
      changed.add(row.studentId);
    }

    const teamKey = `${row.gameId}\u0000${row.teamName}`;
    if (!planned.has(teamKey) && !(ctx.teams.get(row.gameId) ?? []).includes(row.teamName)) {
      planned.add(teamKey);
      newTeams.push({ gameId: row.gameId, name: row.teamName });
    }
  }
  return {
    added,
    newTeams,
    resyncUserIds: resyncFor(changed, ctx.links),
    rows: rows.length,
    students: new Set(rows.map((row) => row.studentId)).size,
    unchanged: rows.length - added - updated,
    updated,
  };
}

export interface StaffContext {
  departments: Map<string, { id: number; name: string; barred: boolean }>;
  staff: Map<string, { nickname: string }>;
  /** Stored (staff, department) rows, by department ID. */
  rows: Map<number, Set<string>>;
  /** Student IDs in the participant roster. */
  participants: Set<string>;
  links: Map<string, string>;
}

export interface StaffRow {
  line: number;
  studentId: string;
  nickname: string;
  departmentId: number;
}

export function validateStaff(
  records: CsvRecord[],
  ctx: StaffContext,
): { errors: LineError[] } | { rows: StaffRow[] } {
  const table = readTable(records, STAFF_COLUMNS);
  const errors = [...table.errors];
  const rows: StaffRow[] = [];
  for (const { line, values: v } of table.rows) {
    const problems = STAFF_COLUMNS.filter((c) => v[c] === "").map((c) => `\`${c}\` is empty.`);
    if (v.nickname.length > NICKNAME_LIMIT) {
      problems.push(`\`nickname\` must be at most ${NICKNAME_LIMIT} characters.`);
    }
    const department = ctx.departments.get(v.department_slug);
    if (v.department_slug !== "" && department === undefined) {
      problems.push(`no department with slug \`${v.department_slug}\`.`);
    }
    if (department?.barred === true && ctx.participants.has(v.student_id)) {
      problems.push(
        `${v.student_id} is a participant, and ${department.name} is a barred department.`,
      );
    }
    errors.push(...problems.map((message) => ({ line, message })));
    if (problems.length === 0 && department !== undefined) {
      rows.push({
        departmentId: department.id,
        line,
        nickname: v.nickname,
        studentId: v.student_id,
      });
    }
  }

  const seen = new Map<string, number>();
  const firstOf = new Map<string, StaffRow>();
  for (const row of rows) {
    const k = `${row.studentId}\u0000${row.departmentId}`;
    const duplicate = seen.get(k);
    if (duplicate === undefined) {
      seen.set(k, row.line);
    } else {
      errors.push({ line: row.line, message: `same student and department as line ${duplicate}.` });
    }
    const first = firstOf.get(row.studentId);
    if (first === undefined) {
      firstOf.set(row.studentId, row);
    } else if (first.nickname !== row.nickname) {
      errors.push({ line: row.line, message: `\`nickname\` differs from line ${first.line}.` });
    }
  }
  return errors.length > 0 ? { errors: byLine(errors) } : { rows };
}

export function diffStaff(rows: StaffRow[], ctx: StaffContext): ImportDiff {
  const changed = new Set<string>();
  let added = 0;
  let updated = 0;
  for (const row of rows) {
    if (ctx.rows.get(row.departmentId)?.has(row.studentId) !== true) {
      added += 1;
      changed.add(row.studentId);
    } else if (ctx.staff.get(row.studentId)?.nickname !== row.nickname) {
      updated += 1;
      changed.add(row.studentId);
    }
  }
  return {
    added,
    newTeams: [],
    resyncUserIds: resyncFor(changed, ctx.links),
    rows: rows.length,
    students: new Set(rows.map((row) => row.studentId)).size,
    unchanged: rows.length - added - updated,
    updated,
  };
}

/** The import preview. Confirm compares it as a string, so keep its order stable. */
export function formatPreview(
  roster: Roster,
  source: string,
  diff: ImportDiff,
  games: Iterable<{ id: number; emoji: string; name: string }> = [],
): string {
  const lines = [
    `**Import ${roster}** from ${source}: ${plural(diff.rows, "row")}, ${plural(diff.students, roster === "staff" ? "staff member" : "student")}`,
    "",
    `Added: ${plural(diff.added, "row")}`,
    `Updated: ${plural(diff.updated, "row")}`,
    `Unchanged: ${plural(diff.unchanged, "row")}`,
  ];
  if (roster === "participants") {
    lines.push(`Teams to create: ${diff.newTeams.length}`);
    const byGame = Map.groupBy(diff.newTeams, (team) => team.gameId);
    for (const game of [...games].toSorted((a, b) => a.id - b.id)) {
      const names = byGame.get(game.id);
      if (names !== undefined) {
        lines.push(`- ${game.emoji} ${game.name}: ${names.map((team) => team.name).join(", ")}`);
      }
    }
  }
  lines.push(`Resynced: ${plural(diff.resyncUserIds.length, "linked member")}`);
  return lines.join("\n");
}

export function formatErrors(errors: LineError[]): string {
  const lines = [
    `The file has ${plural(errors.length, "error")}, so nothing was imported:`,
    ...errors.slice(0, ERROR_LIMIT).map((e) => `Line ${e.line}: ${e.message}`),
  ];
  if (errors.length > ERROR_LIMIT) {
    lines.push(`…and ${errors.length - ERROR_LIMIT} more.`);
  }
  return lines.join("\n");
}
