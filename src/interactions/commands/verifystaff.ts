import { SlashCommandBuilder } from "discord.js";
import type { Command } from "../../types.js";
import { signInReply } from "./verify.js";

// Design: docs/feature/13-verify-onboarding/requirement.md#commands.

const verifystaff: Command = {
  data: new SlashCommandBuilder().setName("verifystaff").setDescription("ยืนยันตัวตนทีมงาน"),

  async execute(interaction) {
    await interaction.reply(signInReply(interaction.user.id, "staff"));
  },
};

export default verifystaff;
