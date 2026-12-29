import {
  type ChatInputCommandInteraction,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandStringOption,
} from "discord.js";
import { reply } from "../../lib/admin-command.js";
import { replyInChunks } from "../../lib/decisions.js";
import { formatTeamList } from "../../lib/team-rules.js";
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
    const handlers = { list };
    const sub = interaction.options.getSubcommand(true) as keyof typeof handlers;
    await handlers[sub](interaction);
  },
};

export default team;
