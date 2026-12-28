import { EmbedBuilder, SlashCommandBuilder } from "discord.js";
import { env } from "../../env.js";
import type { Command } from "../../types.js";

const version: Command = {
  data: new SlashCommandBuilder().setName("version").setDescription("App's version information"),

  async execute(interaction) {
    await interaction.deferReply();
    const msg = new EmbedBuilder()
      .setTitle("CPE Esports 2027 Bot Version Info")
      .setColor(2_326_507)
      .addFields(
        { name: "Commit", value: env.COMMIT_SHA },
        { name: "Commit Message", value: env.COMMIT_MSG },
        { name: "Committer", value: env.BUILD_TRIGGERED_BY },
        { name: "Build Date", value: env.BUILD_TIMESTAMP },
        { name: "Environment", value: env.APP_ENV },
      )
      .setTimestamp()
      .setURL(`https://github.com/gxjakkap/cpe-esports-2027-discord/commit/${env.COMMIT_SHA}`);
    await interaction.editReply({ embeds: [msg] });
  },
};

export default version;
