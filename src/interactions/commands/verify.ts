import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type InteractionReplyOptions,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { createSignInUrl } from "../../lib/entra.js";
import type { RosterKind } from "../../lib/oauth-state.js";
import type { Command } from "../../types.js";

// Design: docs/feature/13-verify-onboarding/requirement.md#commands.

/** The ephemeral reply with the KMUTT sign-in button, shared with `/verifystaff`. */
export function signInReply(userId: string, kind: RosterKind): InteractionReplyOptions {
  const embed = new EmbedBuilder()
    .setTitle("ยืนยันตัวตนด้วยบัญชี KMUTT")
    .setDescription(
      [
        "กดปุ่มด้านล่างเพื่อเข้าสู่ระบบด้วยบัญชี KMUTT (@kmutt.ac.th)",
        "ลิงก์นี้ใช้ได้ 10 นาที และใช้ได้กับบัญชี Discord ของคุณเท่านั้น",
      ].join("\n"),
    )
    .setColor(0x58_65_f2);
  const button = new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setLabel("เข้าสู่ระบบด้วยบัญชี KMUTT")
    .setURL(createSignInUrl(userId, kind));
  return {
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
    embeds: [embed],
    flags: MessageFlags.Ephemeral,
  };
}

const verify: Command = {
  data: new SlashCommandBuilder().setName("verify").setDescription("ยืนยันตัวตนผู้เข้าแข่งขัน"),

  async execute(interaction) {
    await interaction.reply(signInReply(interaction.user.id, "participant"));
  },
};

export default verify;
