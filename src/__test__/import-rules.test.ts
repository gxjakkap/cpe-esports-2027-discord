import { describe, expect, it } from "vitest";

import { parseCsv } from "../lib/csv";
import {
  diffParticipants,
  diffStaff,
  formatErrors,
  formatPreview,
  type LineError,
  type ParticipantContext,
  type StaffContext,
  validateParticipants,
  validateStaff,
} from "../lib/import-rules";

const HEADER =
  "student_id,nickname,alumni,secret,game_slug,team_name,in_game_name,in_game_identifier";
const val = { emoji: "🔫", id: 1, name: "Valorant" };
const rov = { emoji: "🍗", id: 2, name: "RoV" };

function participantCtx(overrides: Partial<ParticipantContext> = {}): ParticipantContext {
  return {
    barredStaff: new Map(),
    games: new Map([
      ["val", val],
      ["rov", rov],
    ]),
    links: new Map(),
    managed: new Map(),
    participants: new Map(),
    rows: new Map(),
    teams: new Map(),
    ...overrides,
  };
}

function records(...lines: string[]) {
  const parsed = parseCsv(lines.join("\n"));
  if ("error" in parsed) {
    throw new Error(parsed.error);
  }
  return parsed.records;
}

function participantErrors(ctx: ParticipantContext, ...rows: string[]): LineError[] {
  const result = validateParticipants(records(HEADER, ...rows), ctx);
  return "errors" in result ? result.errors : [];
}

function participantRows(ctx: ParticipantContext, ...rows: string[]) {
  const result = validateParticipants(records(HEADER, ...rows), ctx);
  if ("errors" in result) {
    throw new Error(formatErrors(result.errors));
  }
  return result.rows;
}

describe(validateParticipants, () => {
  it("reads valid rows, trimmed, with columns in any order", () => {
    const result = validateParticipants(
      records(
        "game_slug, student_id,nickname,alumni,secret,team_name,in_game_name,in_game_identifier,extra",
        " val ,67070501001, กันต์ ,FALSE,,Alpha,kan,kan#1234,ignored",
        "rov,60070501002,บี,true,s3cret,Beta,bee,555,",
      ),
      participantCtx(),
    );
    expect(result).toStrictEqual({
      rows: [
        {
          alumni: false,
          gameId: 1,
          inGameIdentifier: "kan#1234",
          inGameName: "kan",
          line: 2,
          nickname: "กันต์",
          secret: null,
          studentId: "67070501001",
          teamName: "Alpha",
        },
        {
          alumni: true,
          gameId: 2,
          inGameIdentifier: "555",
          inGameName: "bee",
          line: 3,
          nickname: "บี",
          secret: "s3cret",
          studentId: "60070501002",
          teamName: "Beta",
        },
      ],
    });
  });

  it("rejects an empty file, a missing or repeated column, and a header with no rows", () => {
    expect(validateParticipants([], participantCtx())).toStrictEqual({
      errors: [{ line: 1, message: "the file is empty." }],
    });
    expect(
      validateParticipants(
        records("student_id,student_id,nickname,alumni,secret,game_slug,team_name,in_game_name"),
        participantCtx(),
      ),
    ).toStrictEqual({
      errors: [
        { line: 1, message: "column `student_id` appears twice." },
        { line: 1, message: "missing column `in_game_identifier`." },
      ],
    });
    expect(validateParticipants(records(HEADER), participantCtx())).toStrictEqual({
      errors: [{ line: 1, message: "no rows after the header." }],
    });
  });

  it("rejects a row with the wrong number of fields", () => {
    expect(participantErrors(participantCtx(), "1,a,false,,val,A,a")).toStrictEqual([
      { line: 2, message: "expected 8 fields, found 7." },
    ]);
  });

  it("rejects empty required fields, but not an empty secret", () => {
    expect(participantErrors(participantCtx(), ",,,,,,,")).toStrictEqual(
      [
        "student_id",
        "nickname",
        "alumni",
        "game_slug",
        "team_name",
        "in_game_name",
        "in_game_identifier",
      ].map((c) => ({ line: 2, message: `\`${c}\` is empty.` })),
    );
  });

  it("checks alumni, lengths, team names and game slugs", () => {
    const long = "x".repeat(65);
    expect(
      participantErrors(
        participantCtx(),
        `1,${"n".repeat(33)},yes,,val,A,${long},${long}`,
        `2,b,false,,nope,${"t".repeat(78)},b,b#1`,
      ),
    ).toStrictEqual([
      { line: 2, message: "`alumni` must be `true` or `false`." },
      { line: 2, message: "`nickname` must be at most 32 characters." },
      { line: 2, message: "`in_game_name` must be at most 64 characters." },
      { line: 2, message: "`in_game_identifier` must be at most 64 characters." },
      { line: 3, message: "The team name must be 1–77 characters." },
      { line: 3, message: "no game with slug `nope`." },
    ]);
  });

  it("requires a secret for a new alumni, and none for a non-alumni", () => {
    expect(
      participantErrors(participantCtx(), "1,a,true,,val,A,a,a#1", "2,b,false,pw,val,A,b,b#1"),
    ).toStrictEqual([
      { line: 2, message: "`alumni` is true but `secret` is empty." },
      { line: 3, message: "`secret` is set but `alumni` is false." },
    ]);
  });

  it("lets a stored alumni keep their secret", () => {
    const ctx = participantCtx({ participants: new Map([["1", { alumni: true, nickname: "a" }]]) });
    expect(participantRows(ctx, "1,a,true,,val,A,a,a#1")[0]?.secret).toBeNull();
  });

  it("rejects staff of a barred department and managers of the game", () => {
    const ctx = participantCtx({
      barredStaff: new Map([["1", "เทคนิค"]]),
      managed: new Map([["2", new Set([1])]]),
    });
    expect(
      participantErrors(
        ctx,
        "1,a,false,,val,A,a,a#1",
        "2,b,false,,val,A,b,b#1",
        "2,b,false,,rov,A,b,b#1",
      ),
    ).toStrictEqual([
      { line: 2, message: "1 is staff in เทคนิค, a barred department." },
      { line: 3, message: "2 manages Valorant, so can't play it." },
    ]);
  });

  it("rejects a repeated (student, game) and conflicting student fields", () => {
    expect(
      participantErrors(
        participantCtx(),
        "1,a,true,pw,val,A,a,a#1",
        "1,a,true,pw,val,A,a,a#1",
        "1,b,false,,rov,A,a,a#1",
      ),
    ).toStrictEqual([
      { line: 3, message: "same student and game as line 2." },
      { line: 4, message: "`nickname` differs from line 2." },
      { line: 4, message: "`alumni` differs from line 2." },
      { line: 4, message: "`secret` differs from line 2." },
    ]);
  });

  it("rejects team names that differ only in case, in the file or against the DB", () => {
    const ctx = participantCtx({ teams: new Map([[1, ["Alpha"]]]) });
    expect(
      participantErrors(
        ctx,
        "1,a,false,,val,alpha,a,a#1",
        "2,b,false,,rov,Beta,b,b#1",
        "3,c,false,,rov,BETA,c,c#1",
        "4,d,false,,val,Alpha,d,d#1",
      ),
    ).toStrictEqual([
      { line: 2, message: 'team "alpha" differs only in case from "Alpha" (already stored).' },
      { line: 4, message: 'team "BETA" differs only in case from "Beta" (line 3).' },
    ]);
  });

  it("rejects an identifier repeated in one game, ignoring case", () => {
    const stored = { inGameIdentifier: "Taken#1", inGameName: "x", teamName: "A" };
    const ctx = participantCtx({ rows: new Map([[1, new Map([["9", stored]])]]) });
    expect(
      participantErrors(
        ctx,
        "1,a,false,,val,A,a,same#1",
        "2,b,false,,val,A,b,SAME#1",
        "3,c,false,,rov,A,c,same#1",
        "4,d,false,,val,A,d,taken#1",
      ),
    ).toStrictEqual([
      { line: 3, message: '`in_game_identifier` "SAME#1" is already used in this game (line 2).' },
      {
        line: 5,
        message: '`in_game_identifier` "taken#1" is already used in this game (9, already stored).',
      },
    ]);
  });

  it("frees a stored identifier when the file replaces that row", () => {
    const stored = { inGameIdentifier: "old#1", inGameName: "x", teamName: "A" };
    const ctx = participantCtx({ rows: new Map([[1, new Map([["9", stored]])]]) });
    expect(
      participantRows(ctx, "9,i,false,,val,A,x,new#1", "1,a,false,,val,A,a,old#1"),
    ).toHaveLength(2);
  });
});

describe(diffParticipants, () => {
  const stored = { inGameIdentifier: "a#1", inGameName: "a", teamName: "Alpha" };
  const ctx = participantCtx({
    links: new Map([
      ["1", "u1"],
      ["2", "u2"],
      ["3", "u3"],
    ]),
    participants: new Map([
      ["1", { alumni: false, nickname: "a" }],
      ["2", { alumni: true, nickname: "b" }],
    ]),
    rows: new Map([
      [
        1,
        new Map([
          ["1", stored],
          ["2", { ...stored, inGameIdentifier: "b#1", inGameName: "b" }],
        ]),
      ],
    ]),
    teams: new Map([[1, ["Alpha"]]]),
  });

  it("counts added, updated and unchanged rows and the teams to create", () => {
    const rows = participantRows(
      ctx,
      "1,a,false,,val,Alpha,a,a#1",
      "2,b,true,pw,val,Alpha,b,b#1",
      "1,a,false,,rov,Gamma,a,a#1",
      "3,c,false,,val,Beta,c,c#1",
      "4,d,false,,val,Beta,d,d#1",
    );
    expect(diffParticipants(rows, ctx, new Set())).toStrictEqual({
      added: 3,
      newTeams: [
        { gameId: 2, name: "Gamma" },
        { gameId: 1, name: "Beta" },
      ],
      resyncUserIds: ["u1", "u2", "u3"],
      rows: 5,
      students: 4,
      unchanged: 1,
      updated: 1,
    });
  });

  it("treats a matching secret as unchanged", () => {
    const rows = participantRows(ctx, "2,b,true,pw,val,Alpha,b,b#1");
    expect(diffParticipants(rows, ctx, new Set(["2"]))).toMatchObject({
      resyncUserIds: [],
      unchanged: 1,
      updated: 0,
    });
  });

  it("counts a team, in-game or nickname change as an update", () => {
    for (const row of [
      "1,a,false,,val,Beta,a,a#1",
      "1,a,false,,val,Alpha,a2,a#1",
      "1,a,false,,val,Alpha,a,a#2",
      "1,z,false,,val,Alpha,a,a#1",
      "1,a,true,pw,val,Alpha,a,a#1",
    ]) {
      expect(diffParticipants(participantRows(ctx, row), ctx, new Set())).toMatchObject({
        resyncUserIds: ["u1"],
        updated: 1,
      });
    }
  });
});

const STAFF_HEADER = "student_id,nickname,department_slug";

function staffCtx(overrides: Partial<StaffContext> = {}): StaffContext {
  return {
    departments: new Map([
      ["tech", { barred: true, id: 1, name: "เทคนิค" }],
      ["pr", { barred: false, id: 2, name: "ประชาสัมพันธ์" }],
    ]),
    links: new Map(),
    participants: new Set(),
    rows: new Map(),
    staff: new Map(),
    ...overrides,
  };
}

describe(validateStaff, () => {
  it("reads valid rows", () => {
    expect(validateStaff(records(STAFF_HEADER, "1, บี ,pr"), staffCtx())).toStrictEqual({
      rows: [{ departmentId: 2, line: 2, nickname: "บี", studentId: "1" }],
    });
  });

  it("rejects empty fields, a long nickname and an unknown department", () => {
    const result = validateStaff(
      records(STAFF_HEADER, ",,", `1,${"n".repeat(33)},nope`),
      staffCtx(),
    );
    expect(result).toStrictEqual({
      errors: [
        { line: 2, message: "`student_id` is empty." },
        { line: 2, message: "`nickname` is empty." },
        { line: 2, message: "`department_slug` is empty." },
        { line: 3, message: "`nickname` must be at most 32 characters." },
        { line: 3, message: "no department with slug `nope`." },
      ],
    });
  });

  it("rejects a participant in a barred department only", () => {
    const result = validateStaff(
      records(STAFF_HEADER, "1,a,tech", "1,a,pr"),
      staffCtx({ participants: new Set(["1"]) }),
    );
    expect(result).toStrictEqual({
      errors: [{ line: 2, message: "1 is a participant, and เทคนิค is a barred department." }],
    });
  });

  it("rejects a repeated (student, department) and a conflicting nickname", () => {
    const result = validateStaff(records(STAFF_HEADER, "1,a,pr", "1,a,pr", "1,b,tech"), staffCtx());
    expect(result).toStrictEqual({
      errors: [
        { line: 3, message: "same student and department as line 2." },
        { line: 4, message: "`nickname` differs from line 2." },
      ],
    });
  });
});

describe(diffStaff, () => {
  it("counts added, updated and unchanged rows", () => {
    const ctx = staffCtx({
      links: new Map([["2", "u2"]]),
      rows: new Map([[2, new Set(["1", "2"])]]),
      staff: new Map([
        ["1", { nickname: "a" }],
        ["2", { nickname: "b" }],
      ]),
    });
    const result = validateStaff(records(STAFF_HEADER, "1,a,pr", "2,b2,pr", "3,c,pr"), ctx);
    if ("errors" in result) {
      throw new Error(formatErrors(result.errors));
    }
    expect(diffStaff(result.rows, ctx)).toStrictEqual({
      added: 1,
      newTeams: [],
      resyncUserIds: ["u2"],
      rows: 3,
      students: 3,
      unchanged: 1,
      updated: 1,
    });
  });
});

describe(formatPreview, () => {
  const diff = {
    added: 3,
    newTeams: [
      { gameId: 2, name: "Gamma" },
      { gameId: 1, name: "Beta" },
      { gameId: 1, name: "Delta" },
    ],
    resyncUserIds: ["u1"],
    rows: 4,
    students: 3,
    unchanged: 0,
    updated: 1,
  };

  it("lists counts and new teams by game creation order", () => {
    expect(formatPreview("participants", "`roster.csv`", diff, [rov, val])).toBe(
      [
        "**Import participants** from `roster.csv`: 4 rows, 3 students",
        "",
        "Added: 3 rows",
        "Updated: 1 row",
        "Unchanged: 0 rows",
        "Teams to create: 3",
        "- 🔫 Valorant: Beta, Delta",
        "- 🍗 RoV: Gamma",
        "Resynced: 1 linked member",
      ].join("\n"),
    );
  });

  it("leaves teams out of a staff preview", () => {
    expect(formatPreview("staff", "example.com", { ...diff, newTeams: [] })).not.toContain("Teams");
  });
});

describe(formatErrors, () => {
  it("caps the list at 50", () => {
    const errors = Array.from({ length: 52 }, (_, i) => ({ line: i + 2, message: "bad." }));
    const lines = formatErrors(errors).split("\n");
    expect(lines[0]).toBe("The file has 52 errors, so nothing was imported:");
    expect(lines[1]).toBe("Line 2: bad.");
    expect(lines).toHaveLength(52);
    expect(lines.at(-1)).toBe("…and 2 more.");
  });
});
