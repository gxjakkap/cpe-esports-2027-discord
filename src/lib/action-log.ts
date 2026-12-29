import type { EmbedBuilder, Guild } from "discord.js";

/**
 * Posts one embed to `logChannel`. Never throws: an unset or broken log channel must not stop the
 * action being logged, so a failure is only a console warning.
 */
export async function logAction(guild: Guild, embed: EmbedBuilder): Promise<void> {
  try {
    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getSettingsStore } = await import("./settings-store.js");
    const channelId = getSettingsStore().get("logChannel");
    if (channelId === null) {
      console.warn(`[log] logChannel isn't set; dropped "${embed.data.title}"`);
      return;
    }
    const channel = await guild.channels.fetch(channelId);
    if (channel?.isSendable() !== true) {
      throw new Error(`logChannel ${channelId} is missing or the bot can't post in it`);
    }
    await channel.send({ allowedMentions: { parse: [] }, embeds: [embed] });
  } catch (error) {
    console.warn(`[log] couldn't post "${embed.data.title}" to logChannel:`, error);
  }
}
