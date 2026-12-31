import {
  DiscordAPIError,
  type Guild,
  type GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
} from "discord.js";
import { removal } from "../../lib/admin-command.js";
import { type BestEffortStep, runBestEffort } from "../../lib/best-effort.js";
import { decisions, formatProposal, type Prepare, replyInChunks } from "../../lib/decisions.js";
import { plural } from "../../lib/game-rules.js";
import { formatUnlinkPreview } from "../../lib/link-rules.js";
import type { Command } from "../../types.js";

// Design: docs/feature/15-link-commands/requirement.md#unlink-user.

/** The member, or null if they aren't in the server. */
async function fetchMember(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch(userId);
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
      return null;
    }
    throw error;
  }
}

/** Reads the link and the member's roles fresh; `/decision confirm` runs only if the preview is the same. */
function prepareUnlink(guild: Guild, userId: string, userTag: string): Prepare {
  return async () => {
    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getDb } = await import("../../lib/db.js");
    const store = await import("../../lib/link-store.js");
    const { loadSyncData } = await import("../../lib/member-state.js");
    const db = getDb();
    const found = store.getLinkByUser(db, userId);
    if (found === undefined) {
      return { error: `<@${userId}> isn't linked.` };
    }
    const { studentId } = found;
    const member = await fetchMember(guild, userId);
    const { managed } = loadSyncData(db);
    const roleIds =
      member === null
        ? null
        : [...member.roles.cache.keys()].filter((roleId) => managed.has(roleId)).toSorted();

    return {
      preview: formatUnlinkPreview({ roleIds, studentId, userId }),
      run: async () => {
        const reason = `/unlink by ${userTag}`;
        const steps: BestEffortStep[] = [];
        if (member !== null && roleIds !== null && roleIds.length > 0) {
          steps.push(
            removal(`remove ${roleIds.map((id) => `<@&${id}>`).join(", ")} from <@${userId}>`, () =>
              member.roles.remove(roleIds, reason),
            ),
          );
        }
        if (member?.nickname != null) {
          steps.push(
            removal(`clear the nickname of <@${userId}>`, () => member.setNickname(null, reason)),
          );
        }
        const failed = await runBestEffort(steps);
        // Deleted even after a failed call: a wrong link must never block linking the right account.
        store.deleteLink(db, userId);
        const lines = [`Unlinked <@${userId}> from ${studentId}.`];
        if (failed.length > 0) {
          lines.push(`${plural(failed.length, "Discord call")} failed; fix by hand:`, ...failed);
        }
        return lines.join("\n");
      },
      summary: `unlink <@${userId}> from ${studentId}`,
    };
  };
}

const unlink: Command = {
  data: new SlashCommandBuilder()
    .setName("unlink")
    .setDescription("(Admin) Unlink a member, strip the bot's roles and clear their nickname.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addUserOption((opt) =>
      opt.setName("user").setDescription("The linked Discord user.").setRequired(true),
    ),

  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const { guild, options, user } = interaction;
    const result = await decisions.propose(
      user.id,
      prepareUnlink(guild, options.getUser("user", true).id, user.tag),
    );
    await replyInChunks(interaction, "error" in result ? result.error : formatProposal(result));
  },
};

export default unlink;
