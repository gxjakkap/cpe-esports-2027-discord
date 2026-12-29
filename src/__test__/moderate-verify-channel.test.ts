import { describe, expect, it } from "vitest";

import { shouldDeleteVerifyChannelMessage } from "../lib/moderate-verify-channel";

const base = {
  authorIsBot: false,
  channelId: "verify",
  isExempt: false,
  verifyChannelId: "verify",
};

describe(shouldDeleteVerifyChannelMessage, () => {
  it("deletes a plain member message in the verify channel", () => {
    expect(shouldDeleteVerifyChannelMessage(base)).toBe(true);
  });

  it("spares administrators and bots", () => {
    expect(shouldDeleteVerifyChannelMessage({ ...base, isExempt: true })).toBe(false);
    expect(shouldDeleteVerifyChannelMessage({ ...base, authorIsBot: true })).toBe(false);
  });

  it("ignores other channels, and does nothing while verifyChannel is unset", () => {
    expect(shouldDeleteVerifyChannelMessage({ ...base, channelId: "general" })).toBe(false);
    expect(shouldDeleteVerifyChannelMessage({ ...base, verifyChannelId: null })).toBe(false);
  });
});
