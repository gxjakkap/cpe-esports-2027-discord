import {
  type ChatInputCommandInteraction,
  DiscordAPIError,
  type Guild,
  MessageFlags,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
} from "discord.js";
import { reply } from "../../lib/admin-command.js";
import { replyInChunks } from "../../lib/decisions.js";
import { formatLookup, formatUnlinkedUser } from "../../lib/lookup-rules.js";
import type { Command } from "../../types.js";

// Design: docs/feature/17-admin-reads/requirement.md#lookup-user-student_id-public.

async function isInServer(guild: Guild, userId: string): Promise<boolean> {
  try {
    await guild.members.fetch(userId);
    return true;
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
      return false;
    }
    throw error;
  }
}

async function run(interaction: ChatInputCommandInteraction<"cached">): Promise<string> {
  const user = interaction.options.getUser("user");
  const studentId = interaction.options.getString("student_id")?.trim() ?? "";
  // Loaded lazily (not a top-level import) so this module stays importable
  // without pulling in bun:sqlite; see src/lib/db.ts.
  const { getDb } = await import("../../lib/db.js");
  const store = await import("../../lib/lookup-store.js");
  const db = getDb();

  const id = user === null ? studentId : store.getLinkByUser(db, user.id);
  const userId = user === null ? store.getLinkByStudent(db, studentId) : user.id;
  const failedAttempts = userId === undefined ? 0 : store.getFailedAttempts(db, userId);
  if (id === undefined) {
    return formatUnlinkedUser(user!.id, failedAttempts);
  }
  return formatLookup({
    failedAttempts,
    link:
      userId === undefined
        ? null
        : { inServer: await isInServer(interaction.guild, userId), userId },
    record: store.getStudentRecord(db, id),
    studentId: id,
  });
}

const lookup: Command = {
  data: new SlashCommandBuilder()
    .setName("lookup")
    .setDescription("(Admin) Everything the bot knows about one student or Discord account.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption((opt) => opt.setName("user").setDescription("The Discord account."))
    .addStringOption((opt) => opt.setName("student_id").setDescription("The student ID."))
    .addBooleanOption((opt) =>
      opt.setName("public").setDescription("Post the reply visibly in this channel."),
    ),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const hasUser = interaction.options.getUser("user") !== null;
    const hasId = (interaction.options.getString("student_id")?.trim() ?? "") !== "";
    if (hasUser === hasId) {
      await reply(interaction, "Give exactly one of `user` or `student_id`.");
      return;
    }
    const ephemeral = !(interaction.options.getBoolean("public") ?? false);
    // The member fetch can take a while.
    await interaction.deferReply(ephemeral ? { flags: MessageFlags.Ephemeral } : {});
    await replyInChunks(interaction, await run(interaction), ephemeral);
  },
};

export default lookup;
