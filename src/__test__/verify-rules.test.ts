import { describe, expect, it } from "vitest";

import { type VerifyFacts, decideVerify, verifyLogEmbed, verifyPage } from "../lib/verify-rules";

const facts: VerifyFacts = {
  discordUserId: "u1",
  idLinkedTo: null,
  inOtherRoster: false,
  inRoster: true,
  isMember: true,
  userLinkedTo: null,
};

describe(decideVerify, () => {
  it("links a new member in the roster", () => {
    expect(decideVerify(facts)).toStrictEqual({ isNew: true, result: "linked" });
  });

  it("counts a link to the same account as a success", () => {
    expect(decideVerify({ ...facts, idLinkedTo: "u1", userLinkedTo: "67" })).toStrictEqual({
      isNew: false,
      result: "linked",
    });
  });

  it("checks membership before anything else", () => {
    expect(decideVerify({ ...facts, inRoster: false, isMember: false })).toStrictEqual({
      result: "not-member",
    });
  });

  it("rejects an ID outside the roster, hinting at the other roster", () => {
    expect(decideVerify({ ...facts, idLinkedTo: "u2", inRoster: false })).toStrictEqual({
      result: "not-in-roster",
      useOther: false,
    });
    expect(decideVerify({ ...facts, inOtherRoster: true, inRoster: false })).toStrictEqual({
      result: "not-in-roster",
      useOther: true,
    });
  });

  it("rejects an ID linked to another account", () => {
    expect(decideVerify({ ...facts, idLinkedTo: "u2" })).toStrictEqual({
      by: "u2",
      result: "id-taken",
    });
  });

  it("rejects an account linked to another ID", () => {
    expect(decideVerify({ ...facts, userLinkedTo: "66" })).toStrictEqual({
      by: "66",
      result: "user-taken",
    });
  });
});

describe(verifyPage, () => {
  const base = { roster: "participant", studentId: "67070501", supportName: "ช่วยเหลือ" } as const;

  it("welcomes, and asks to contact staff when sync had trouble", () => {
    const ok = verifyPage({ isNew: true, result: "linked" }, { ...base, syncTrouble: false });
    expect(ok.ok).toBe(true);
    expect(ok.message).not.toContain("#ช่วยเหลือ");
    const trouble = verifyPage({ isNew: true, result: "linked" }, { ...base, syncTrouble: true });
    expect(trouble.ok).toBe(true);
    expect(trouble.message).toContain("#ช่วยเหลือ");
  });

  it("names the student ID, the other command and the support channel", () => {
    const page = verifyPage(
      { result: "not-in-roster", useOther: true },
      { ...base, syncTrouble: false },
    );
    expect(page.ok).toBe(false);
    expect(page.message).toContain("67070501");
    expect(page.message).toContain("/verifystaff");
    expect(page.message).toContain("#ช่วยเหลือ");
    const staff = verifyPage(
      { result: "not-in-roster", useOther: true },
      { ...base, roster: "staff", syncTrouble: false },
    );
    expect(staff.message).toContain("/verify ");
  });

  it("falls back to a generic support channel when it isn't set", () => {
    const page = verifyPage(
      { by: "u2", result: "id-taken" },
      { ...base, supportName: null, syncTrouble: false },
    );
    expect(page.ok).toBe(false);
    expect(page.message).toContain("ช่อง support");
  });
});

describe(verifyLogEmbed, () => {
  const who = { discordUserId: "u1", roster: "staff", studentId: "67" } as const;

  it("skips members who aren't in the server", () => {
    expect(verifyLogEmbed({ result: "not-member" }, who, [])).toBeNull();
  });

  it("logs a link with its sync notes", () => {
    const embed = verifyLogEmbed({ isNew: false, result: "linked" }, who, ["roles.add failed"]);
    const json = JSON.stringify(embed?.toJSON());
    expect(embed?.data.title).toBe("Verified");
    expect(json).toContain("existing");
    expect(json).toContain("roles.add failed");
  });

  it("logs a rejection naming the other account", () => {
    const embed = verifyLogEmbed({ by: "u2", result: "id-taken" }, who, []);
    expect(embed?.data.title).toBe("Verification rejected");
    expect(JSON.stringify(embed?.toJSON())).toContain("<@u2>");
  });
});
