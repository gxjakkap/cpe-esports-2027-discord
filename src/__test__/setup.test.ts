import { describe, expect, it } from "vitest";

import { validateSetupRoles } from "../interactions/commands/setup";

const role = (id: string, managed = false) => ({ id, managed, name: `role-${id}` });

describe(validateSetupRoles, () => {
  it("accepts no roles, one role, or two different roles", () => {
    expect(validateSetupRoles("g", [null, null])).toBeNull();
    expect(validateSetupRoles("g", [role("1"), null])).toBeNull();
    expect(validateSetupRoles("g", [role("1"), role("2")])).toBeNull();
  });

  it("rejects the same role for both", () => {
    expect(validateSetupRoles("g", [role("1"), role("1")])).toBe(
      "Participant and Staff must be different roles.",
    );
  });

  it("rejects @everyone and managed roles", () => {
    expect(validateSetupRoles("g", [null, role("g")])).toBe("`@everyone` can't be a base role.");
    expect(validateSetupRoles("g", [role("1", true), null])).toBe(
      "**role-1** is managed by a bot or an integration, so it can't be a base role.",
    );
  });
});
