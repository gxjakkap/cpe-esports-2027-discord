import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

import { logAction } from "../../lib/action-log.js";
import {
  buildDecisionLogEmbed,
  confirmReply,
  decisions,
  replyInChunks,
} from "../../lib/decisions.js";
import type { Command } from "../../types.js";

const decision: Command = {
  data: new SlashCommandBuilder()
    .setName("decision")
    .setDescription("(Admin) Apply or drop your pending destructive command.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub.setName("confirm").setDescription("Re-check and apply your pending command."),
    )
    .addSubcommand((sub) => sub.setName("cancel").setDescription("Drop your pending command.")),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const { guild, user } = interaction;

    if (interaction.options.getSubcommand(true) === "cancel") {
      const summary = decisions.cancel(user.id);
      await replyInChunks(
        interaction,
        summary === null ? "Nothing to cancel." : `Cancelled: ${summary}.`,
      );
      if (summary !== null) {
        await logAction(
          guild,
          buildDecisionLogEmbed({ result: "cancelled", summary, userId: user.id }),
        );
      }
      return;
    }

    // Re-checking and running can touch many roles and channels: past Discord's 3-second reply window.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const outcome = await decisions.confirm(user.id);
    await replyInChunks(interaction, confirmReply(outcome));
    if (outcome.kind === "ran" || outcome.kind === "failed") {
      const detail = outcome.kind === "ran" ? outcome.result : outcome.error;
      await logAction(
        guild,
        buildDecisionLogEmbed({
          detail,
          result: outcome.kind,
          summary: outcome.summary,
          userId: user.id,
        }),
      );
    }
  },
};

export default decision;
