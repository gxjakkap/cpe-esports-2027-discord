import { PermissionFlagsBits } from "discord.js";
import type { Message } from "discord.js";
import { logAction } from "../lib/action-log.js";
import {
  buildHoneypotLogEmbed,
  createHoneypotEnforcer,
  shouldBanHoneypotPoster,
} from "../lib/honeypot.js";
import { shouldDeleteVerifyChannelMessage } from "../lib/moderate-verify-channel.js";
import type { Event } from "../types.js";

const enforceHoneypot = createHoneypotEnforcer();

const messageCreate: Event<"messageCreate"> = {
  async execute(message: Message) {
    const { guild } = message;
    if (guild === null) {
      return;
    }

    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getSettingsStore } = await import("../lib/settings-store.js");
    const store = getSettingsStore();

    // A missing member means the author already left, so they can't be an admin.
    const isExempt = message.member?.permissions.has(PermissionFlagsBits.Administrator) ?? false;
    const shouldBan = shouldBanHoneypotPoster({
      authorIsBot: message.author.bot,
      channelId: message.channelId,
      honeypotChannelId: store.get("honeypotChannel"),
      isExempt,
    });
    if (!shouldBan) {
      const shouldDelete = shouldDeleteVerifyChannelMessage({
        authorIsBot: message.author.bot,
        channelId: message.channelId,
        isExempt,
        verifyChannelId: store.get("verifyChannel"),
      });
      if (shouldDelete) {
        await message.delete().catch((error: unknown) => {
          console.error("[messageCreate] couldn't delete a verify-channel message:", error);
        });
      }
      return;
    }

    // Only messages created from now on are ever seen here; nothing scans channel history.
    await enforceHoneypot(
      {
        accountCreatedAt: message.author.createdAt,
        channelId: message.channelId,
        content: message.content,
        userId: message.author.id,
        username: message.author.username,
      },
      {
        ban: async () => {
          await guild.members.ban(message.author.id, {
            deleteMessageSeconds: 0,
            reason: `Honeypot: posted in <#${message.channelId}>`,
          });
        },
        deleteMessage: async () => {
          await message.delete();
        },
        log: async (entry) => {
          await logAction(guild, buildHoneypotLogEmbed(entry));
        },
      },
    );
  },
  name: "messageCreate",
};

export default messageCreate;
