import { EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { logAction } from "../../lib/action-log.js";
import { reply } from "../../lib/admin-command.js";
import { replyInChunks } from "../../lib/decisions.js";
import { checkLink } from "../../lib/link-rules.js";
import type { Command } from "../../types.js";
import { formatSyncResult } from "./resync.js";

// Design: docs/feature/15-link-commands/requirement.md#link-user-student_id.

const link: Command = {
  data: new SlashCommandBuilder()
    .setName("link")
    .setDescription("(Admin) Link a Discord user to a roster student ID by hand, then sync them.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption((opt) =>
      opt.setName("user").setDescription("The Discord user.").setRequired(true),
    )
    .addStringOption((opt) =>
      opt
        .setName("student_id")
        .setDescription("A student ID in the participant or staff roster.")
        .setRequired(true),
    ),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    // Syncing roles and the nickname can pass Discord's 3-second reply window.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const user = interaction.options.getUser("user", true);
    const studentId = interaction.options.getString("student_id", true).trim();

    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getDb } = await import("../../lib/db.js");
    const store = await import("../../lib/link-store.js");
    const db = getDb();
    const check = checkLink({
      inRoster: store.isInRoster(db, studentId),
      isBot: user.bot,
      studentId,
      studentLink: store.getLinkByStudent(db, studentId)?.discordUserId ?? null,
      userId: user.id,
      userLink: store.getLinkByUser(db, user.id)?.studentId ?? null,
    });
    if ("error" in check) {
      await reply(interaction, check.error);
      return;
    }

    const lines = [check.same ? "Already linked." : `Linked <@${user.id}> to ${studentId}.`];
    if (!check.same) {
      // No await since the checks above, so nothing else can take the pair in between.
      store.insertLink(db, studentId, user.id);
      await logAction(
        interaction.guild,
        new EmbedBuilder()
          .setTitle("Linked")
          .setColor(0x58_65_f2)
          .addFields(
            { inline: true, name: "Admin", value: `<@${interaction.user.id}>` },
            { inline: true, name: "Member", value: `<@${user.id}>` },
            { inline: true, name: "Student ID", value: studentId },
          )
          .setTimestamp(),
      );
    }

    const member = interaction.options.getMember("user");
    if (member === null) {
      lines.push("Not in the server: they're synced when they join.");
    } else {
      const { syncMember } = await import("../../lib/member-state.js");
      const result = await syncMember(member);
      if (result.linked) {
        lines.push(...formatSyncResult(user.id, result.plan, result.failed));
      }
    }
    await replyInChunks(interaction, lines.join("\n"));
  },
};

export default link;
