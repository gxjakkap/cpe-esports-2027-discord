import { PermissionFlagsBits } from "discord.js";
import { describe, expect, it } from "vitest";

import {
  channelPermissionWarnings,
  formatSetting,
  missingSettingMessage,
  validateChannelSetting,
} from "../lib/settings-keys";

const NONE = { honeypotChannel: null, logChannel: null, supportChannel: null, verifyChannel: null };

describe(missingSettingMessage, () => {
  it("points channel keys to /settings and role keys to /setup", () => {
    expect(missingSettingMessage("verifyChannel")).toBe(
      "`verifyChannel` isn't set. Run `/settings set-channel key:verifyChannel`.",
    );
    expect(missingSettingMessage("staffRole")).toBe("`staffRole` isn't set. Run `/setup`.");
  });
});

describe(formatSetting, () => {
  it("mentions channels and roles, and says when a key is unset", () => {
    expect(formatSetting("logChannel", "1")).toBe("`logChannel`: <#1> (`1`)");
    expect(formatSetting("participantRole", "2")).toBe("`participantRole`: <@&2> (`2`)");
    expect(formatSetting("supportChannel", null)).toBe("`supportChannel`: not set");
  });
});

describe(validateChannelSetting, () => {
  it("lets non-honeypot keys share a channel", () => {
    expect(validateChannelSetting("supportChannel", "a", { ...NONE, logChannel: "a" })).toBeNull();
  });

  it("rejects a honeypot that is another key's channel", () => {
    expect(validateChannelSetting("honeypotChannel", "a", { ...NONE, verifyChannel: "a" })).toBe(
      "The honeypot can't be the same channel as `verifyChannel`.",
    );
  });

  it("allows setting the honeypot to the channel it already is", () => {
    expect(
      validateChannelSetting("honeypotChannel", "a", { ...NONE, honeypotChannel: "a" }),
    ).toBeNull();
  });

  it("rejects pointing another key at the honeypot", () => {
    expect(validateChannelSetting("logChannel", "a", { ...NONE, honeypotChannel: "a" })).toBe(
      "That channel is the honeypot: anyone posting there is banned, so it can't be `logChannel`.",
    );
  });
});

describe(channelPermissionWarnings, () => {
  it("has nothing to say when the bot can do everything", () => {
    expect(channelPermissionWarnings("honeypotChannel", () => true)).toStrictEqual([]);
  });

  it("names each missing permission for the key", () => {
    expect(
      channelPermissionWarnings(
        "honeypotChannel",
        (flag) => flag === PermissionFlagsBits.BanMembers,
      ),
    ).toStrictEqual([
      "Bot can't see the honeypot channel: it won't notice messages there.",
      "Bot lacks **Manage Messages** in the honeypot channel: messages won't be deleted.",
    ]);
    expect(channelPermissionWarnings("supportChannel", () => false)).toStrictEqual([]);
  });
});
