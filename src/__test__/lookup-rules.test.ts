import { describe, expect, it } from "vitest";

import {
  formatLookup,
  formatUnlinkedUser,
  formatUnverifiedAll,
  formatUnverifiedGame,
  type Lookup,
  type StudentRecord,
  type UnverifiedPlayer,
} from "../lib/lookup-rules";

const participant: StudentRecord["participant"] = {
  alumni: false,
  games: [
    {
      emoji: "🔫",
      inGameIdentifier: "Kant#1234",
      inGameName: "Kant",
      name: "Valorant",
      team: "Alpha",
    },
    { emoji: "🍗", inGameIdentifier: "555", inGameName: "kant", name: "RoV", team: null },
  ],
  nickname: "กันต์",
};
const staff: StudentRecord["staff"] = {
  departments: [
    { barred: true, name: "เทคนิค" },
    { barred: false, name: "กราฟิก" },
  ],
  managed: [{ emoji: "🔫", name: "Valorant" }],
  nickname: "กันต์ staff",
};
const base: Lookup = {
  failedAttempts: 0,
  link: null,
  record: { participant: null, staff: null },
  studentId: "67070501001",
};

describe(formatLookup, () => {
  it("says no record when nothing is known", () => {
    expect(formatLookup(base)).toBe("No record for student ID `67070501001`.");
  });

  it("shows a participant with games, teams and in-game names", () => {
    expect(
      formatLookup({
        ...base,
        link: { inServer: true, userId: "u1" },
        record: { participant, staff: null },
      }),
    ).toBe(
      [
        "**Student ID `67070501001`**",
        "Link: <@u1>, in server",
        "",
        "**Participant**: กันต์, alumni: no",
        "- 🔫 Valorant: team Alpha, Kant · Kant#1234",
        "- 🍗 RoV: no team, kant · 555",
        "",
        "Not on the staff roster",
      ].join("\n"),
    );
  });

  it("shows staff departments, barred ones and managed games", () => {
    const text = formatLookup({ ...base, record: { participant: null, staff } });
    expect(text).toContain("Link: not linked");
    expect(text).toContain("Not on the participant roster");
    expect(text).toContain("**Staff**: กันต์ staff");
    expect(text).toContain("- Departments: เทคนิค (barred), กราฟิก");
    expect(text).toContain("- Manages: 🔫 Valorant");
  });

  it("shows both rosters and says none for empty lists", () => {
    const text = formatLookup({
      ...base,
      record: { participant, staff: { departments: [], managed: [], nickname: "s" } },
    });
    expect(text).toContain("**Participant**");
    expect(text).toContain("- Departments: none");
    expect(text).toContain("- Manages: none");
    expect(text).not.toContain("Not on");
  });

  it("shows a link with no roster entry", () => {
    expect(formatLookup({ ...base, link: { inServer: false, userId: "u1" } })).toBe(
      ["**Student ID `67070501001`**", "Link: <@u1>, left the server", "Not on either roster"].join(
        "\n",
      ),
    );
  });

  it("shows alumni attempts and the lock", () => {
    const record = { participant: { ...participant, alumni: true }, staff: null };
    const link = { inServer: true, userId: "u1" };
    expect(formatLookup({ ...base, failedAttempts: 4, link, record })).toContain(
      "Alumni attempts: 4 failed\n",
    );
    expect(formatLookup({ ...base, failedAttempts: 5, link, record })).toContain(
      "Alumni attempts: 5 failed, locked",
    );
    expect(formatLookup({ ...base, link, record })).not.toContain("Alumni attempts");
  });
});

describe(formatUnlinkedUser, () => {
  it("adds attempts only when there are some", () => {
    expect(formatUnlinkedUser("u1", 0)).toBe("<@u1> isn't linked to a student ID.");
    expect(formatUnlinkedUser("u1", 6)).toBe(
      "<@u1> isn't linked to a student ID.\nAlumni attempts: 6 failed, locked",
    );
  });
});

const val = { gameEmoji: "🔫", gameId: 1, gameName: "Valorant" };
const rov = { gameEmoji: "🍗", gameId: 2, gameName: "RoV" };
const player = (studentId: string, game: typeof val, team: string | null): UnverifiedPlayer => ({
  ...game,
  nickname: `n${studentId}`,
  studentId,
  team,
});

describe(formatUnverifiedGame, () => {
  const game = { emoji: "🔫", name: "Valorant" };

  it("lists unlinked players with their team", () => {
    expect(formatUnverifiedGame(game, [player("1", val, "Alpha"), player("2", val, null)], 5)).toBe(
      [
        "**🔫 Valorant: 2 of 5 players unverified**",
        "- `1` n1 (team Alpha)",
        "- `2` n2 (no team)",
      ].join("\n"),
    );
  });

  it("says when everyone is verified", () => {
    expect(formatUnverifiedGame(game, [], 3)).toBe("Everyone in 🔫 Valorant is verified.");
  });
});

describe(formatUnverifiedAll, () => {
  it("groups players by game, then staff by department, counting each student once", () => {
    const text = formatUnverifiedAll(
      [player("1", val, "Alpha"), player("2", val, null), player("1", rov, null)],
      [
        { departmentId: 3, departmentName: "เทคนิค", nickname: "s2", studentId: "2" },
        { departmentId: null, departmentName: null, nickname: "s9", studentId: "9" },
      ],
    );
    expect(text).toBe(
      [
        "**3 unverified students**",
        "",
        "**🔫 Valorant**",
        "- `1` n1 (team Alpha)",
        "- `2` n2 (no team)",
        "",
        "**🍗 RoV**",
        "- `1` n1 (no team)",
        "",
        "**Staff: เทคนิค**",
        "- `2` s2",
        "",
        "**Staff: No department**",
        "- `9` s9",
      ].join("\n"),
    );
  });

  it("says when everyone is verified", () => {
    expect(formatUnverifiedAll([], [])).toBe("Everyone on the roster is verified.");
  });
});
