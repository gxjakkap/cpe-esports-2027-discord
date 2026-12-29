import {
  type ChatInputCommandInteraction,
  type Guild,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandStringOption,
} from "discord.js";
import { removal, reply } from "../../lib/admin-command.js";
import { runBestEffort } from "../../lib/best-effort.js";
import { decisions, formatProposal, type Prepare, replyInChunks } from "../../lib/decisions.js";
import { formatDeletePreview, formatTeamList } from "../../lib/team-rules.js";
import type { Command } from "../../types.js";

// Design: docs/feature/10-team-commands/requirement.md.

type Interaction = ChatInputCommandInteraction<"cached">;

const CHOICE_NAME_LIMIT = 100;

// Loaded lazily (not a top-level import) so this module stays importable
// without pulling in bun:sqlite; see src/lib/db.ts.
async function loadStore() {
  const { getDb } = await import("../../lib/db.js");
  return {
    db: getDb(),
    games: await import("../../lib/game-store.js"),
    teams: await import("../../lib/team-store.js"),
  };
}

/** Looks up the `game` option, replying if there's no such game. */
async function findGame(interaction: Interaction) {
  const slug = interaction.options.getString("game", true);
  const loaded = await loadStore();
  const game = loaded.games.getGameBySlug(loaded.db, slug);
  if (game === undefined) {
    await reply(interaction, `No game with slug "${slug}".`);
    return null;
  }
  return { ...loaded, game };
}

async function list(interaction: Interaction) {
  const lookup = await findGame(interaction);
  if (lookup === null) {
    return;
  }
  const { db, game, teams } = lookup;
  const lines = formatTeamList(
    game,
    teams.listTeams(db, game.id),
    teams.listTeamMembers(db, game.id),
  );
  await replyInChunks(
    interaction,
    lines.join("\n"),
    !(interaction.options.getBoolean("public") ?? false),
  );
}

/** Reads the team fresh; `/decision confirm` calls it again and runs only if the preview is the same. */
function prepareDelete(guild: Guild, slug: string, name: string, userTag: string): Prepare {
  return async () => {
    const { db, games, teams } = await loadStore();
    const game = games.getGameBySlug(db, slug);
    if (game === undefined) {
      return { error: `No game with slug "${slug}".` };
    }
    const found = teams.getTeam(db, game.id, name);
    if (found === undefined) {
      return { error: `No team "${name}" in ${game.name}.` };
    }
    const teamRows = teams.countTeamRows(db, found.id);

    return {
      preview: formatDeletePreview({ game, team: found, teamRows }),
      run: async () => {
        const reason = `/team delete by ${userTag}`;
        const steps = [
          removal(`delete <#${found.textChannelId}>`, async () =>
            guild.channels.delete(found.textChannelId, reason),
          ),
          removal(`delete <#${found.voiceChannelId}>`, async () =>
            guild.channels.delete(found.voiceChannelId, reason),
          ),
          removal(`delete <@&${found.roleId}>`, async () =>
            guild.roles.delete(found.roleId, reason),
          ),
        ];
        const failed = await runBestEffort(steps);
        if (failed.length > 0) {
          throw new Error(
            `${failed.length} of ${steps.length} Discord calls failed, so the team is kept. ` +
              `Fix them and run the delete again:\n${failed.join("\n")}`,
          );
        }
        // No resync: deleting the role took it off members, and team names aren't in nicknames.
        teams.deleteTeam(db, found.id);
        return `Deleted team **${found.name}** from ${game.emoji} ${game.name}; cleared it from ${teamRows} participant rows.`;
      },
      summary: `delete team ${name} of ${slug}`,
    };
  };
}

async function remove(interaction: Interaction) {
  const { guild, options, user } = interaction;
  const result = await decisions.propose(
    user.id,
    prepareDelete(
      guild,
      options.getString("game", true),
      options.getString("team", true),
      user.tag,
    ),
  );
  await replyInChunks(interaction, "error" in result ? result.error : formatProposal(result));
}

const gameOption = (opt: SlashCommandStringOption) =>
  opt.setName("game").setDescription("The game.").setRequired(true).setAutocomplete(true);

const data = new SlashCommandBuilder()
  .setName("team")
  .setDescription("(Admin) List and delete teams.")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) =>
    sub
      .setName("list")
      .setDescription("Teams of a game, their members and who has verified.")
      .addStringOption(gameOption)
      .addBooleanOption((opt) =>
        opt.setName("public").setDescription("Post the reply visibly in this channel."),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("delete")
      .setDescription("Delete a team's role and channels. Asks for /decision confirm.")
      .addStringOption(gameOption)
      .addStringOption((opt) =>
        opt.setName("team").setDescription("The team.").setRequired(true).setAutocomplete(true),
      ),
  );

const team: Command = {
  async autocomplete(interaction) {
    const { db, games, teams } = await loadStore();
    const focused = interaction.options.getFocused(true);
    if (focused.name === "game") {
      await interaction.respond(
        games.searchGames(db, focused.value).map((g) => ({
          name: `${g.emoji} ${g.name} (${g.slug})`.slice(0, CHOICE_NAME_LIMIT),
          value: g.slug,
        })),
      );
      return;
    }
    const game = games.getGameBySlug(db, interaction.options.getString("game") ?? "");
    await interaction.respond(
      game === undefined
        ? []
        : teams
            .searchTeams(db, game.id, focused.value)
            .map((t) => ({ name: t.name, value: t.name })),
    );
  },
  data,
  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const handlers = { delete: remove, list };
    const sub = interaction.options.getSubcommand(true) as keyof typeof handlers;
    await handlers[sub](interaction);
  },
};

export default team;
