import { describe, expect, it } from "vitest";

import { checkLink, formatRemovePreview, formatUnlinkPreview } from "../lib/link-rules";

const facts = {
  inRoster: true,
  isBot: false,
  studentId: "67070501001",
  studentLink: null,
  userId: "u1",
  userLink: null,
};

describe(checkLink, () => {
  it("accepts a free pair in the roster", () => {
    expect(checkLink(facts)).toStrictEqual({ same: false });
  });

  it("treats the same pair as already linked", () => {
    expect(checkLink({ ...facts, studentLink: "u1", userLink: "67070501001" })).toStrictEqual({
      same: true,
    });
  });

  it("rejects bots, unknown IDs and taken links, in that order", () => {
    expect(checkLink({ ...facts, inRoster: false, isBot: true })).toStrictEqual({
      error: "Bots can't be linked.",
    });
    expect(checkLink({ ...facts, inRoster: false, userLink: "x" })).toStrictEqual({
      error: "67070501001 isn't in the participant or staff roster.",
    });
    expect(checkLink({ ...facts, studentLink: "u2", userLink: "other" })).toStrictEqual({
      error: "<@u1> is already linked to other. Run /unlink first.",
    });
    expect(checkLink({ ...facts, studentLink: "u2" })).toStrictEqual({
      error: "67070501001 is already linked to <@u2>. Run /unlink first.",
    });
  });
});

describe(formatUnlinkPreview, () => {
  it("lists the roles and the nickname for a member in the server", () => {
    expect(formatUnlinkPreview({ roleIds: ["r1", "r2"], studentId: "s1", userId: "u1" })).toBe(
      [
        "**Unlink <@u1> from s1**",
        "",
        "Roles removed: <@&r1>, <@&r2>",
        "Nickname cleared.",
        "Roster rows stay; the ID can be linked again.",
      ].join("\n"),
    );
    expect(formatUnlinkPreview({ roleIds: [], studentId: "s1", userId: "u1" })).toContain(
      "Roles removed: none",
    );
  });

  it("only deletes the link for a member who left", () => {
    const preview = formatUnlinkPreview({ roleIds: null, studentId: "s1", userId: "u1" });
    expect(preview).toContain("Not in the server: only the link is deleted.");
    expect(preview).not.toContain("Nickname");
  });
});

describe(formatRemovePreview, () => {
  const base = {
    game: { emoji: "🔫", name: "Valorant", slug: "val" },
    gameCount: 2,
    nickname: "กันต์",
    studentId: "s1",
    teamName: "Alpha",
    userId: "u1",
  };

  it("names the team, the linked member and the other games", () => {
    expect(formatRemovePreview(base)).toBe(
      [
        "**Remove s1 (กันต์) from 🔫 Valorant (`val`)**",
        "",
        "Team: Alpha",
        "Linked member <@u1> is resynced.",
        "Stays in 1 other game.",
      ].join("\n"),
    );
  });

  it("says when it's the last game, with no team or link", () => {
    const preview = formatRemovePreview({ ...base, gameCount: 1, teamName: null, userId: null });
    expect(preview).toContain("Team: none");
    expect(preview).toContain("Not linked.");
    expect(preview).toContain("Last game: the student is removed from the participant roster too.");
  });
});
