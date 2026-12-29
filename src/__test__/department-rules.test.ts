import { describe, expect, it } from "vitest";

import {
  type DepartmentFootprint,
  formatDeletePreview,
  formatOverlaps,
} from "../lib/department-rules.js";

describe(formatDeletePreview, () => {
  const footprint: DepartmentFootprint = {
    department: { barred: true, name: "เทคนิค", roleId: "d1", roleOwned: true, slug: "tech" },
    roleHolders: 0,
    staffRows: 3,
    syncUserIds: ["u1", "u2"],
  };

  it("deletes an owned role", () => {
    expect(formatDeletePreview(footprint)).toBe(
      [
        "**Delete department เทคนิค (`tech`)**, barred",
        "",
        "Role deleted: <@&d1>",
        "Removed: 3 staff rows",
        "Resynced: 2 linked members",
      ].join("\n"),
    );
  });

  it("unlinks a linked role and counts its holders", () => {
    const preview = formatDeletePreview({
      department: { ...footprint.department, barred: false, roleOwned: false },
      roleHolders: 1,
      staffRows: 1,
      syncUserIds: [],
    });
    expect(preview).toBe(
      [
        "**Delete department เทคนิค (`tech`)**",
        "",
        "Role unlinked, not deleted: <@&d1>, removed from 1 member",
        "Removed: 1 staff row",
        "Resynced: 0 linked members",
      ].join("\n"),
    );
  });
});

describe(formatOverlaps, () => {
  it("says when nobody overlaps", () => {
    expect(formatOverlaps("เทคนิค", [])).toBe(
      "No one in **เทคนิค** is also in the participant roster.",
    );
  });

  it("lists linked and unlinked students with their games", () => {
    const text = formatOverlaps("เทคนิค", [
      {
        discordUserId: "u1",
        games: [
          { emoji: "🔫", name: "Valorant" },
          { emoji: "🍗", name: "RoV" },
        ],
        nickname: "กันต์",
        studentId: "67070501001",
      },
      { discordUserId: null, games: [], nickname: "บี", studentId: "67070501002" },
    ]);
    expect(text.split("\n")).toEqual([
      "2 students in **เทคนิค** are also in the participant roster, which barred doesn't allow. Nobody was removed:",
      "- `67070501001` กันต์: 🔫 Valorant, 🍗 RoV (<@u1>)",
      "- `67070501002` บี: no games (not linked)",
    ]);
  });
});
