import { describe, expect, it } from "vitest";

import { formatResyncReport, formatSyncResult } from "../interactions/commands/resync";

describe(formatSyncResult, () => {
  it("lists what changed, warnings and failures", () => {
    const lines = formatSyncResult(
      "u1",
      { add: ["g1"], nickname: "กันต์ 38 🔫", remove: ["m2", "S"], warnings: ["w"] },
      ['set nickname of <@u1> to "กันต์ 38 🔫"'],
    );

    expect(lines).toStrictEqual([
      "**Synced <@u1>.**",
      "Added: <@&g1>",
      "Removed: <@&m2>, <@&S>",
      "Nickname: กันต์ 38 🔫",
      "",
      "Warnings (1):",
      "w",
      "",
      "Failed (1):",
      'set nickname of <@u1> to "กันต์ 38 🔫"',
    ]);
  });

  it("says already correct when nothing changed", () => {
    const plan = { add: [], nickname: null, remove: [], warnings: [] };

    expect(formatSyncResult("u1", plan, [])).toStrictEqual([
      "**Synced <@u1>.**",
      "Already correct.",
    ]);
  });
});

describe(formatResyncReport, () => {
  it("counts and lists, leaving out empty sections", () => {
    expect(
      formatResyncReport({
        alreadyCorrect: 5,
        failed: [],
        notInServer: ["u9"],
        updated: 2,
        warnings: new Set(["`staffRole` isn't set. Run `/setup`."]),
      }),
    ).toStrictEqual([
      "**Resync done.**",
      "Updated: 2",
      "Already correct: 5",
      "",
      "Not in server (1):",
      "<@u9>",
      "",
      "Warnings (1):",
      "`staffRole` isn't set. Run `/setup`.",
    ]);
  });
});
