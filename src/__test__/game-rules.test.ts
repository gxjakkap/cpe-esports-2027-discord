import { describe, expect, it } from "vitest";

import {
  categoryName,
  checkAssign,
  checkUnassign,
  formatDeletePreview,
  type GameFootprint,
  linkedRoleProblem,
  managerRoleName,
  parseEmoji,
  parseName,
  parseSlug,
} from "../lib/game-rules";

describe(parseName, () => {
  it("trims and accepts 1–80 characters", () => {
    expect(parseName("  Valorant ")).toStrictEqual({ value: "Valorant" });
    expect(parseName("x".repeat(80))).toStrictEqual({ value: "x".repeat(80) });
  });

  it("rejects blank and over-long names", () => {
    expect(parseName("   ")).toHaveProperty("error");
    expect(parseName("x".repeat(81))).toHaveProperty("error");
  });
});

describe(parseSlug, () => {
  it("accepts lowercase letters, digits and dashes up to 20 characters", () => {
    expect(parseSlug("val")).toStrictEqual({ value: "val" });
    expect(parseSlug(" rov-2027 ")).toStrictEqual({ value: "rov-2027" });
    expect(parseSlug("a".repeat(20))).toStrictEqual({ value: "a".repeat(20) });
  });

  it("rejects capitals, spaces, other characters and over-long slugs", () => {
    for (const slug of ["Val", "my game", "val_1", "วาโล", "", "a".repeat(21)]) {
      expect(parseSlug(slug)).toHaveProperty("error");
    }
  });
});

describe(parseEmoji, () => {
  it("accepts one unicode emoji, including flags and ZWJ sequences", () => {
    for (const emoji of ["🔫", "⚽", "❤️", "🇹🇭", "👨‍👩‍👧"]) {
      expect(parseEmoji(emoji)).toStrictEqual({ value: emoji });
    }
    expect(parseEmoji(" 🍗 ")).toStrictEqual({ value: "🍗" });
  });

  it("rejects custom emoji, text, two emojis and blanks", () => {
    for (const emoji of ["<:val:123456789012345678>", "<a:spin:1>", "a", "🔫🍗", "🔫 x", ""]) {
      expect(parseEmoji(emoji)).toHaveProperty("error");
    }
  });
});

describe(categoryName, () => {
  it("leaves the number off the main category and adds it to overflow ones", () => {
    expect(categoryName("🔫", "Valorant", 1)).toBe("🔫 Valorant");
    expect(categoryName("🔫", "Valorant", 3)).toBe("🔫 Valorant (3)");
  });
});

describe(managerRoleName, () => {
  it("puts the slug in brackets", () => {
    expect(managerRoleName("val")).toBe("[val] Manager");
  });
});

describe(linkedRoleProblem, () => {
  const role = { editable: true, id: "r1", managed: false, name: "Valo" };

  it("accepts an assignable, unused role", () => {
    expect(linkedRoleProblem("g", role, false)).toBeNull();
  });

  it("rejects @everyone, managed, unassignable and used roles", () => {
    expect(linkedRoleProblem("g", { ...role, id: "g" }, false)).toContain("@everyone");
    expect(linkedRoleProblem("g", { ...role, managed: true }, false)).toContain("managed");
    expect(linkedRoleProblem("g", { ...role, editable: false }, false)).toContain("highest role");
    expect(linkedRoleProblem("g", role, true)).toContain("already used");
  });

  it("names the kind of role it was asked for", () => {
    expect(linkedRoleProblem("g", { ...role, id: "g" }, false)).toContain("a game role");
    expect(linkedRoleProblem("g", { ...role, managed: true }, false, "department")).toContain(
      "a department role",
    );
  });
});

describe(formatDeletePreview, () => {
  const footprint: GameFootprint = {
    categoryIds: ["c1", "c2"],
    game: {
      emoji: "🔫",
      managerRoleId: "m1",
      name: "Valorant",
      roleId: "g1",
      roleOwned: true,
      slug: "val",
    },
    managerRows: 1,
    participantRows: 3,
    roleHolders: 0,
    strayChannelIds: [],
    syncUserIds: ["u1", "u2"],
    teams: [{ name: "A", roleId: "t1", textChannelId: "x1", voiceChannelId: "v1" }],
  };

  it("lists everything an owned game role takes with it", () => {
    expect(formatDeletePreview(footprint)).toBe(
      [
        "**Delete game 🔫 Valorant (`val`)**",
        "",
        "Teams deleted, with their role and channels (1):",
        "- A: <@&t1>, <#x1>, <#v1>",
        "",
        "Categories deleted (2): <#c1>, <#c2>",
        "Roles deleted: <@&m1>, <@&g1>",
        "",
        "Removed: 3 participant rows, 1 manager assignment",
        "Resynced: 2 linked members",
      ].join("\n"),
    );
  });

  it("keeps a linked role, and names stray channels", () => {
    const preview = formatDeletePreview({
      ...footprint,
      game: { ...footprint.game, roleOwned: false },
      roleHolders: 1,
      strayChannelIds: ["s1"],
      teams: [],
    });

    expect(preview).toContain("- none");
    expect(preview).toContain("Roles deleted: <@&m1>\n");
    expect(preview).toContain("Role unlinked, not deleted: <@&g1>, removed from 1 member");
    expect(preview).toContain("Kept, left without a category (1): <#s1>");
  });
});

describe(checkAssign, () => {
  const game = "🔫 **Valorant**";
  const staff = { isStaff: true, manages: false, plays: false, studentId: "s1" };

  it("accepts linked staff who don't play the game", () => {
    expect(checkAssign("u1", game, staff)).toStrictEqual({ same: false, studentId: "s1" });
  });

  it("treats an existing assignment as a resync", () => {
    expect(checkAssign("u1", game, { ...staff, manages: true })).toStrictEqual({
      same: true,
      studentId: "s1",
    });
  });

  it("rejects unlinked users, non-staff and players of the game", () => {
    expect(checkAssign("u1", game, null)).toStrictEqual({ error: "<@u1> isn't linked." });
    expect(checkAssign("u1", game, { ...staff, isStaff: false })).toStrictEqual({
      error: "<@u1> (s1) isn't in the staff roster.",
    });
    expect(checkAssign("u1", game, { ...staff, plays: true })).toStrictEqual({
      error: "<@u1> (s1) plays 🔫 **Valorant**, so can't manage it.",
    });
  });
});

describe(checkUnassign, () => {
  const game = "🔫 **Valorant**";
  const manager = { isStaff: true, manages: true, plays: false, studentId: "s1" };

  it("accepts a manager of the game", () => {
    expect(checkUnassign("u1", game, manager)).toStrictEqual({ studentId: "s1" });
  });

  it("rejects unlinked users and non-managers", () => {
    expect(checkUnassign("u1", game, null)).toStrictEqual({ error: "<@u1> isn't linked." });
    expect(checkUnassign("u1", game, { ...manager, manages: false })).toStrictEqual({
      error: "<@u1> (s1) doesn't manage 🔫 **Valorant**.",
    });
  });
});
