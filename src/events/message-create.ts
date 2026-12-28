import { PermissionFlagsBits } from "discord.js";
import type { Message } from "discord.js";
import {
  buildHoneypotLogEmbed,
  createHoneypotEnforcer,
  HONEYPOT_CHANNEL_KEY,
  HONEYPOT_LOG_CHANNEL_KEY,
  shouldBanHoneypotPoster,
} from "../lib/honeypot.js";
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

    const shouldBan = shouldBanHoneypotPoster({
      authorIsBot: message.author.bot,
      channelId: message.channelId,
      honeypotChannelId: store.get(HONEYPOT_CHANNEL_KEY),
      // A missing member means the author already left, so they can't be an admin.
      isExempt: message.member?.permissions.has(PermissionFlagsBits.Administrator) ?? false,
    });
    if (!shouldBan) {
      return;
    }

    const logChannelId = store.get(HONEYPOT_LOG_CHANNEL_KEY);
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
          const logChannel =
            logChannelId === null ? null : await guild.channels.fetch(logChannelId);
          if (logChannel?.isTextBased() !== true) {
            throw new Error("honeypot log channel is missing or not a text channel");
          }
          await logChannel.send({ embeds: [buildHoneypotLogEmbed(entry)] });
        },
      },
    );
  },
  name: "messageCreate",
};

export default messageCreate;
