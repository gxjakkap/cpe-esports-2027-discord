import { describe, expect, it } from "vitest";

import {
  formatDeletePreview,
  formatTeamList,
  parseTeamName,
  pickCategory,
  teamRoleName,
  teamSlug,
} from "../lib/team-rules";

const game = { emoji: "🔫", name: "Valorant", slug: "val" };

describe(parseTeamName, () => {
  it("trims and accepts 1–77 characters", () => {
    expect(parseTeamName("  Alpha ")).toStrictEqual({ value: "Alpha" });
    expect(parseTeamName("x".repeat(77))).toStrictEqual({ value: "x".repeat(77) });
  });

  it("rejects blank and over-long names", () => {
    expect(parseTeamName("  ")).toHaveProperty("error");
    expect(parseTeamName("x".repeat(78))).toHaveProperty("error");
  });

  it("keeps the role name within Discord's 100 characters", () => {
    expect(teamRoleName("a".repeat(20), "x".repeat(77))).toHaveLength(100);
  });
});

describe(teamSlug, () => {
  it("lowercases and joins words with dashes", () => {
    expect(teamSlug("Team  Alpha 2")).toBe("team-alpha-2");
    expect(teamSlug("ทีม ก")).toBe("ทีม-ก");
  });
});

describe(pickCategory, () => {
  it("uses the first category with room for two channels", () => {
    expect(pickCategory([{ children: 10, position: 1 }])).toBe(1);
    expect(
      pickCategory([
        { children: 49, position: 1 },
        { children: 48, position: 2 },
      ]),
    ).toBe(2);
  });

  it("asks for the next overflow position when every category is full", () => {
    expect(
      pickCategory([
        { children: 50, position: 1 },
        { children: 49, position: 2 },
      ]),
    ).toBe(3);
  });
});

describe(formatDeletePreview, () => {
  it("lists the role, both channels and the cleared rows", () => {
    const team = { name: "Alpha", roleId: "r1", textChannelId: "t1", voiceChannelId: "v1" };
    expect(formatDeletePreview({ game, team, teamRows: 1 })).toBe(
      [
        "**Delete team Alpha from 🔫 Valorant (`val`)**",
        "",
        "Role deleted: <@&r1>",
        "Channels deleted: <#t1>, <#v1>",
        "Team cleared from 1 participant row; they stay in the game.",
      ].join("\n"),
    );
  });
});

describe(formatTeamList, () => {
  it("groups members by team, sorted, with players without a team last", () => {
    const teams = [
      { id: 1, name: "Alpha", roleId: "r1", textChannelId: "t1" },
      { id: 2, name: "Beta", roleId: "r2", textChannelId: "t2" },
    ];
    const member = (studentId: string, nickname: string, ign: string, teamId: number | null) => ({
      inGameIdentifier: `${ign}#${studentId.at(-1)}`,
      inGameName: ign,
      nickname,
      studentId,
      teamId,
    });
    const members = [
      { ...member("672", "บี", "bee", 1), userId: null },
      { ...member("671", "เอ", "ae", 1), userId: "u1" },
      { ...member("673", "ซี", "c", null), userId: "u3" },
    ];
    expect(formatTeamList(game, teams, members)).toStrictEqual([
      "**🔫 Valorant (`val`): 2 teams**",
      "2 of 3 players verified",
      "",
      "**Alpha** <@&r1> <#t1>",
      "- 671 เอ (ae · ae#1) <@u1>",
      "- 672 บี (bee · bee#2) unverified",
      "",
      "**Beta** <@&r2> <#t2>",
      "- no members",
      "",
      "**No team**",
      "- 673 ซี (c · c#3) <@u3>",
    ]);
  });

  it("leaves out the no-team group when everyone has a team", () => {
    expect(formatTeamList(game, [], [])).toStrictEqual([
      "**🔫 Valorant (`val`): 0 teams**",
      "0 of 0 players verified",
    ]);
  });
});
