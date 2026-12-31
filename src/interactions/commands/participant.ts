import {
  type ChatInputCommandInteraction,
  type Guild,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { resyncUsers } from "../../lib/admin-command.js";
import { decisions, formatProposal, type Prepare, replyInChunks } from "../../lib/decisions.js";
import { plural } from "../../lib/game-rules.js";
import { formatRemovePreview } from "../../lib/link-rules.js";
import type { Command } from "../../types.js";

// Design: docs/feature/15-link-commands/requirement.md#participant-remove-student_id-game.

const CHOICE_NAME_LIMIT = 100;

// Loaded lazily (not a top-level import) so this module stays importable
// without pulling in bun:sqlite; see src/lib/db.ts.
async function loadStore() {
  const { getDb } = await import("../../lib/db.js");
  return {
    db: getDb(),
    games: await import("../../lib/game-store.js"),
    links: await import("../../lib/link-store.js"),
  };
}

/** Reads the row fresh; `/decision confirm` calls it again and runs only if the preview is the same. */
function prepareRemove(guild: Guild, studentId: string, slug: string): Prepare {
  return async () => {
    const { db, games, links } = await loadStore();
    const game = games.getGameBySlug(db, slug);
    if (game === undefined) {
      return { error: `No game with slug "${slug}".` };
    }
    const row = links.getPlayerRow(db, studentId, game.id);
    if (row === undefined) {
      return { error: `${studentId} doesn't play ${game.name}.` };
    }

    return {
      preview: formatRemovePreview({ ...row, game, studentId }),
      run: async () => {
        links.removePlayer(db, studentId, game.id);
        const lines = [
          `Removed ${studentId} from ${game.emoji} ${game.name}` +
            (row.gameCount <= 1 ? " and from the participant roster." : "."),
        ];
        if (row.userId !== null) {
          const { failed, synced } = await resyncUsers(guild, [row.userId]);
          lines.push(
            synced === 0 ? `<@${row.userId}> isn't in the server.` : `Resynced <@${row.userId}>.`,
          );
          if (failed.length > 0) {
            lines.push(`${plural(failed.length, "Discord call")} failed:`, ...failed);
          }
        }
        return lines.join("\n");
      },
      summary: `remove ${studentId} from ${slug}`,
    };
  };
}

async function remove(interaction: ChatInputCommandInteraction<"cached">) {
  const { guild, options, user } = interaction;
  const result = await decisions.propose(
    user.id,
    prepareRemove(
      guild,
      options.getString("student_id", true).trim(),
      options.getString("game", true),
    ),
  );
  await replyInChunks(interaction, "error" in result ? result.error : formatProposal(result));
}

const participant: Command = {
  async autocomplete(interaction) {
    const { db, games } = await loadStore();
    await interaction.respond(
      games.searchGames(db, interaction.options.getFocused()).map((g) => ({
        name: `${g.emoji} ${g.name} (${g.slug})`.slice(0, CHOICE_NAME_LIMIT),
        value: g.slug,
      })),
    );
  },
  data: new SlashCommandBuilder()
    .setName("participant")
    .setDescription("(Admin) Manage participant roster rows.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName("remove")
        .setDescription("Take a student out of one game. Asks for /decision confirm.")
        .addStringOption((opt) =>
          opt.setName("student_id").setDescription("The student ID.").setRequired(true),
        )
        .addStringOption((opt) =>
          opt.setName("game").setDescription("The game.").setRequired(true).setAutocomplete(true),
        ),
    ),
  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await remove(interaction);
  },
};

export default participant;
