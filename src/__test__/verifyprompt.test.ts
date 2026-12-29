import { describe, expect, it } from "vitest";

import { buildVerifyPrompt } from "../interactions/commands/verifyprompt";

describe(buildVerifyPrompt, () => {
  it("names both verify commands", () => {
    const { description } = buildVerifyPrompt(null).data;

    expect(description).toContain("`/verify`");
    expect(description).toContain("`/verifystaff`");
    expect(description).not.toContain("<#");
  });

  it("points to the support channel when it is set", () => {
    expect(buildVerifyPrompt("42").data.description).toContain("<#42>");
  });
});
