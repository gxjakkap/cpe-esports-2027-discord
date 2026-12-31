import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { reply } from "../../lib/admin-command.js";
import { replyInChunks } from "../../lib/decisions.js";
import { formatUnverifiedAll, formatUnverifiedGame } from "../../lib/lookup-rules.js";
import type { Command } from "../../types.js";

// Design: docs/feature/17-admin-reads/requirement.md#unverified-game-public.

const CHOICE_NAME_LIMIT = 100;

// Loaded lazily (not a top-level import) so this module stays importable
// without pulling in bun:sqlite; see src/lib/db.ts.
async function loadStore() {
  const { getDb } = await import("../../lib/db.js");
  return {
    db: getDb(),
    games: await import("../../lib/game-store.js"),
    store: await import("../../lib/lookup-store.js"),
  };
}

const unverified: Command = {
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
    .setName("unverified")
    .setDescription("(Admin) Roster entries with no linked Discord account.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName("game")
        .setDescription("Only this game's players; leave out for both rosters.")
        .setAutocomplete(true),
    )
    .addBooleanOption((opt) =>
      opt.setName("public").setDescription("Post the reply visibly in this channel."),
    ),

  async execute(interaction) {
    const { db, games, store } = await loadStore();
    const slug = interaction.options.getString("game");
    const ephemeral = !(interaction.options.getBoolean("public") ?? false);
    if (slug === null) {
      await replyInChunks(
        interaction,
        formatUnverifiedAll(store.listUnverifiedPlayers(db), store.listUnverifiedStaff(db)),
        ephemeral,
      );
      return;
    }
    const game = games.getGameBySlug(db, slug);
    if (game === undefined) {
      await reply(interaction, `No game with slug "${slug}".`);
      return;
    }
    await replyInChunks(
      interaction,
      formatUnverifiedGame(
        game,
        store.listUnverifiedPlayers(db, game.id),
        store.countPlayers(db, game.id),
      ),
      ephemeral,
    );
  },
};

export default unverified;
