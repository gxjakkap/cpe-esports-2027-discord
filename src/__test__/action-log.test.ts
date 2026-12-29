import { EmbedBuilder, type Guild } from "discord.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { logAction } from "../lib/action-log";

const settings = new Map<string, string>();
vi.mock(import("../lib/settings-store"), () => ({
  getSettingsStore: () => ({ get: (key: string) => settings.get(key) ?? null }) as never,
}));

function fakeGuild(send: () => Promise<unknown>) {
  const channel = { isSendable: () => true, send: vi.fn(send) };
  const fetch = vi.fn(async () => channel);
  const guild = { channels: { fetch } } as unknown as Guild;
  return { channel, fetch, guild };
}

const embed = new EmbedBuilder().setTitle("Something happened");

describe(logAction, () => {
  beforeEach(() => {
    settings.clear();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("posts the embed to logChannel", async () => {
    settings.set("logChannel", "c1");
    const { channel, fetch, guild } = fakeGuild(async () => {});

    await logAction(guild, embed);

    expect(fetch).toHaveBeenCalledWith("c1");
    expect(channel.send).toHaveBeenCalledWith({ allowedMentions: { parse: [] }, embeds: [embed] });
  });

  it("only warns when logChannel isn't set", async () => {
    const { channel, guild } = fakeGuild(async () => {});

    await logAction(guild, embed);

    expect(channel.send).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("swallows a failed send", async () => {
    settings.set("logChannel", "c1");
    const { guild } = fakeGuild(async () => {
      throw new Error("Missing Permissions");
    });

    await expect(logAction(guild, embed)).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledOnce();
  });
});
