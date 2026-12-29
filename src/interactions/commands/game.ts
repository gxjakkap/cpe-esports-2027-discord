import {
  ChannelType,
  type ChatInputCommandInteraction,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from "discord.js";
import { logAction } from "../../lib/action-log.js";
import {
  categoryName,
  linkedRoleProblem,
  managerRoleName,
  type Parsed,
  parseEmoji,
  parseName,
  parseSlug,
} from "../../lib/game-rules.js";
import type { Command } from "../../types.js";

// Design: docs/feature/8-game-commands/requirement.md.

type Interaction = ChatInputCommandInteraction<"cached">;

const NO_MENTIONS = { parse: [] };
const CHOICE_NAME_LIMIT = 100;

// Loaded lazily (not a top-level import) so this module stays importable
// without pulling in bun:sqlite; see src/lib/db.ts.
async function loadStore() {
  const { getDb } = await import("../../lib/db.js");
  return { db: getDb(), store: await import("../../lib/game-store.js") };
}

async function reply(interaction: Interaction, content: string) {
  await (interaction.deferred
    ? interaction.editReply({ allowedMentions: NO_MENTIONS, content })
    : interaction.reply({ allowedMentions: NO_MENTIONS, content, flags: MessageFlags.Ephemeral }));
}

function logEmbed(title: string, userId: string, detail: string): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle(title)
    .setColor(0x58_65_f2)
    .addFields(
      { inline: true, name: "Admin", value: `<@${userId}>` },
      { name: "Game", value: detail },
    )
    .setTimestamp();
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The first error among the parsed options, or their values in order. */
function collect(parsed: Parsed[]): { error: string } | { values: string[] } {
  const failed = parsed.find((p) => "error" in p);
  return failed === undefined
    ? { values: parsed.map((p) => (p as { value: string }).value) }
    : (failed as { error: string });
}

async function create(interaction: Interaction) {
  const { guild, options, user } = interaction;
  const inputs = collect([
    parseName(options.getString("name", true)),
    parseSlug(options.getString("slug", true)),
    parseEmoji(options.getString("emoji", true)),
  ]);
  if ("error" in inputs) {
    await reply(interaction, inputs.error);
    return;
  }
  const [name = "", slug = "", emoji = ""] = inputs.values;
  const linked = options.getRole("role");

  const { db, store } = await loadStore();
  if (store.getGameBySlug(db, slug) !== undefined) {
    await reply(interaction, `The slug \`${slug}\` is already taken.`);
    return;
  }
  const emojiOwner = store.getGameByEmoji(db, emoji);
  if (emojiOwner !== undefined) {
    await reply(interaction, `${emoji} is already the emoji of **${emojiOwner.name}**.`);
    return;
  }
  if (linked !== null) {
    const problem = linkedRoleProblem(guild.id, linked, store.isRoleInUse(db, linked.id));
    if (problem !== null) {
      await reply(interaction, problem);
      return;
    }
  }

  // Two roles and a category: past Discord's 3-second reply window.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reason = `/game create by ${user.tag}`;
  const created: { delete: (reason?: string) => Promise<unknown> }[] = [];
  try {
    let gameRole = linked;
    if (gameRole === null) {
      gameRole = await guild.roles.create({ name, permissions: [], reason });
      created.push(gameRole);
    }
    const managerRole = await guild.roles.create({
      name: managerRoleName(slug),
      permissions: [],
      reason,
    });
    created.push(managerRole);
    const category = await guild.channels.create({
      name: categoryName(emoji, name, 1),
      permissionOverwrites: [
        { deny: [PermissionFlagsBits.ViewChannel], id: guild.roles.everyone.id },
        {
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.ManageRoles,
          ],
          id: interaction.client.user.id,
        },
      ],
      reason,
      type: ChannelType.GuildCategory,
    });
    created.push(category);
    store.createGame(
      db,
      {
        emoji,
        managerRoleId: managerRole.id,
        name,
        roleId: gameRole.id,
        roleOwned: linked === null,
        slug,
      },
      category.id,
    );

    const lines = [
      `Created ${emoji} **${name}** (\`${slug}\`).`,
      `Game role: <@&${gameRole.id}> (${linked === null ? "created" : "linked"})`,
      `Manager role: <@&${managerRole.id}>`,
      `Category: <#${category.id}>`,
    ];
    await reply(interaction, lines.join("\n"));
    await logAction(guild, logEmbed("Game created", user.id, lines.join("\n")));
  } catch (error) {
    // Undo in reverse so nothing is left without a game row.
    for (const resource of created.toReversed()) {
      // eslint-disable-next-line no-await-in-loop -- a few deletes, in order
      await resource.delete("/game create failed").catch((cleanupError: unknown) => {
        console.error("[game] couldn't clean up after a failed create:", cleanupError);
      });
    }
    await reply(interaction, `Couldn't create the game: ${errorText(error)}`);
  }
}

const data = new SlashCommandBuilder()
  .setName("game")
  .setDescription("(Admin) Create, edit and delete games.")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) =>
    sub
      .setName("create")
      .setDescription("Create a game with its role, manager role and category.")
      .addStringOption((opt) =>
        opt.setName("name").setDescription("Display name, such as Valorant.").setRequired(true),
      )
      .addStringOption((opt) =>
        opt
          .setName("slug")
          .setDescription("Short ID used in CSVs and role names: a-z, 0-9 and -. Can't change.")
          .setRequired(true),
      )
      .addStringOption((opt) =>
        opt
          .setName("emoji")
          .setDescription("One unicode emoji shown in nicknames (no custom emoji).")
          .setRequired(true),
      )
      .addRoleOption((opt) =>
        opt
          .setName("role")
          .setDescription("Existing role to link; a new one is created if left out."),
      ),
  );

const game: Command = {
  async autocomplete(interaction) {
    const { db, store } = await loadStore();
    const games = store.searchGames(db, interaction.options.getFocused());
    await interaction.respond(
      games.map((g) => ({
        name: `${g.emoji} ${g.name} (${g.slug})`.slice(0, CHOICE_NAME_LIMIT),
        value: g.slug,
      })),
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
    await create(interaction);
  },
};

export default game;
