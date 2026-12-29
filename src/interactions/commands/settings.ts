import {
  ChannelType,
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import {
  CHANNEL_KEYS,
  type ChannelKey,
  channelPermissionWarnings,
  formatSetting,
  ROLE_KEYS,
  type SettingKey,
  validateChannelSetting,
} from "../../lib/settings-keys.js";
import type { Command } from "../../types.js";

const choices = (keys: readonly string[]) => keys.map((key) => ({ name: key, value: key }));
const ALL_KEYS = [...CHANNEL_KEYS, ...ROLE_KEYS];

async function reply(interaction: ChatInputCommandInteraction, content: string, isPublic = false) {
  await interaction.reply({
    allowedMentions: { parse: [] },
    content,
    flags: isPublic ? undefined : MessageFlags.Ephemeral,
  });
}

const settings: Command = {
  data: new SlashCommandBuilder()
    .setName("settings")
    .setDescription("(Admin) Configure the bot's channels and show its settings.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("set-channel")
        .setDescription("Point a setting at a channel.")
        .addStringOption((opt) =>
          opt
            .setName("key")
            .setDescription("Setting to change.")
            .setRequired(true)
            .addChoices(...choices(CHANNEL_KEYS)),
        )
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("Text channel to use.")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("get")
        .setDescription("Show one setting.")
        .addStringOption((opt) =>
          opt
            .setName("key")
            .setDescription("Setting to show.")
            .setRequired(true)
            .addChoices(...choices(ALL_KEYS)),
        )
        .addBooleanOption((opt) =>
          opt.setName("public").setDescription("Post the reply visibly in this channel."),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("list")
        .setDescription("Show every setting.")
        .addBooleanOption((opt) =>
          opt.setName("public").setDescription("Post the reply visibly in this channel."),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName("clear")
        .setDescription("Unset a channel setting.")
        .addStringOption((opt) =>
          opt
            .setName("key")
            .setDescription("Setting to clear.")
            .setRequired(true)
            .addChoices(...choices(CHANNEL_KEYS)),
        ),
    ),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await reply(interaction, "This command can only be run in a server.");
      return;
    }

    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getSettingsStore } = await import("../../lib/settings-store.js");
    const store = getSettingsStore();
    const isPublic = interaction.options.getBoolean("public") ?? false;

    switch (interaction.options.getSubcommand(true)) {
      case "get": {
        const key = interaction.options.getString("key", true) as SettingKey;
        await reply(interaction, formatSetting(key, store.get(key)), isPublic);
        return;
      }
      case "list": {
        const lines = ALL_KEYS.map((key) => formatSetting(key, store.get(key)));
        await reply(interaction, lines.join("\n"), isPublic);
        return;
      }
      case "clear": {
        const key = interaction.options.getString("key", true) as ChannelKey;
        const wasSet = store.get(key) !== null;
        store.remove(key);
        await reply(interaction, wasSet ? `Cleared \`${key}\`.` : `\`${key}\` wasn't set.`);
        return;
      }
      default: {
        const key = interaction.options.getString("key", true) as ChannelKey;
        const channel = interaction.options.getChannel("channel", true, [ChannelType.GuildText]);
        const current = Object.fromEntries(CHANNEL_KEYS.map((k) => [k, store.get(k)])) as Record<
          ChannelKey,
          string | null
        >;
        const problem = validateChannelSetting(key, channel.id, current);
        if (problem !== null) {
          await reply(interaction, problem);
          return;
        }
        store.set(key, channel.id);

        // Only advisory: the setting is saved either way, so an admin can fix permissions afterwards.
        const { me } = interaction.guild.members;
        const warnings =
          me === null
            ? ["Couldn't check the bot's permissions."]
            : channelPermissionWarnings(key, (flag) => channel.permissionsFor(me).has(flag));
        const lines = [`\`${key}\` set to <#${channel.id}>.`];
        if (warnings.length > 0) {
          lines.push("", "⚠️ Check the bot's permissions:", ...warnings);
        }
        await reply(interaction, lines.join("\n"));
      }
    }
  },
};

export default settings;
