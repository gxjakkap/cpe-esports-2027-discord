import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { missingSettingMessage } from "../../lib/settings-keys.js";
import type { Command } from "../../types.js";

const PROMPT_COLOR = 0x58_65_f2;

/** Text only, no buttons: members run the slash commands themselves. */
export function buildVerifyPrompt(supportChannelId: string | null): EmbedBuilder {
  const lines = [
    "**ผู้เข้าแข่งขัน** ใช้คำสั่ง `/verify`",
    "**ทีมงาน** ใช้คำสั่ง `/verifystaff`",
    "",
    "เมื่อยืนยันตัวตนสำเร็จ บอทจะให้ยศและตั้งชื่อเล่นให้โดยอัตโนมัติ",
  ];
  if (supportChannelId !== null) {
    lines.push("", `หากพบปัญหา ติดต่อทีมงานได้ที่ <#${supportChannelId}>`);
  }
  return new EmbedBuilder()
    .setTitle("ยืนยันตัวตนเพื่อเข้าร่วมเซิร์ฟเวอร์")
    .setDescription(lines.join("\n"))
    .setColor(PROMPT_COLOR);
}

const verifyprompt: Command = {
  data: new SlashCommandBuilder()
    .setName("verifyprompt")
    .setDescription("(Admin) Post the verification prompt in the verify channel.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getSettingsStore } = await import("../../lib/settings-store.js");
    const store = getSettingsStore();

    const verifyChannelId = store.get("verifyChannel");
    if (verifyChannelId === null) {
      await interaction.reply({
        content: missingSettingMessage("verifyChannel"),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    // A deleted channel makes fetch throw; treat it the same as one the bot can't post in.
    const channel = await interaction.guild.channels.fetch(verifyChannelId).catch(() => null);
    if (channel?.isSendable() !== true) {
      await interaction.reply({
        content: `\`verifyChannel\` is <#${verifyChannelId}>, which is gone or the bot can't post in. Run \`/settings set-channel key:verifyChannel\`.`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    await channel.send({ embeds: [buildVerifyPrompt(store.get("supportChannel"))] });
    await interaction.reply({ content: "Prompt sent.", flags: MessageFlags.Ephemeral });
  },
};

export default verifyprompt;
