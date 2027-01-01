import {
  ChannelType,
  type ChatInputCommandInteraction,
  EmbedBuilder,
  type Guild,
  type GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandStringOption,
  type SlashCommandUserOption,
} from "discord.js";
import { logAction } from "../../lib/action-log.js";
import {
  errorText,
  privateOverwrites,
  removal,
  reply,
  resyncUsers,
} from "../../lib/admin-command.js";
import { type BestEffortStep, runBestEffort } from "../../lib/best-effort.js";
import { decisions, formatProposal, type Prepare, replyInChunks } from "../../lib/decisions.js";
import { retryOnGatewayRateLimit } from "../../lib/gateway-retry.js";
import {
  categoryName,
  checkAssign,
  checkUnassign,
  formatDeletePreview,
  gameLabel,
  linkedRoleProblem,
  managerRoleName,
  type Parsed,
  parseEmoji,
  parseName,
  parseSlug,
} from "../../lib/game-rules.js";
import type { Command } from "../../types.js";
import { formatSyncResult } from "./resync.js";

// Design: docs/feature/8-game-commands/requirement.md; /game mgr: docs/feature/16-game-managers.

type Interaction = ChatInputCommandInteraction<"cached">;

const CHOICE_NAME_LIMIT = 100;

// Loaded lazily (not a top-level import) so this module stays importable
// without pulling in bun:sqlite; see src/lib/db.ts.
async function loadStore() {
  const { getDb } = await import("../../lib/db.js");
  return { db: getDb(), store: await import("../../lib/game-store.js") };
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
      permissionOverwrites: privateOverwrites(guild),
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

/** Looks up the `game` option, replying if there's no such game. */
async function findGame(interaction: Interaction) {
  const slug = interaction.options.getString("game", true);
  const { db, store } = await loadStore();
  const found = store.getGameBySlug(db, slug);
  if (found === undefined) {
    await reply(interaction, `No game with slug "${slug}".`);
    return null;
  }
  return { db, found, store };
}

async function edit(interaction: Interaction) {
  const { guild, options, user } = interaction;
  const rawName = options.getString("name");
  const rawEmoji = options.getString("emoji");
  if (rawName === null && rawEmoji === null) {
    await reply(interaction, "Give a new `name`, a new `emoji`, or both.");
    return;
  }
  const newName = rawName === null ? null : parseName(rawName);
  const newEmoji = rawEmoji === null ? null : parseEmoji(rawEmoji);
  for (const parsed of [newName, newEmoji]) {
    if (parsed !== null && "error" in parsed) {
      await reply(interaction, parsed.error);
      return;
    }
  }
  const lookup = await findGame(interaction);
  if (lookup === null) {
    return;
  }
  const { db, found, store } = lookup;
  const name = newName !== null && "value" in newName ? newName.value : found.name;
  const emoji = newEmoji !== null && "value" in newEmoji ? newEmoji.value : found.emoji;
  const emojiOwner = store.getGameByEmoji(db, emoji);
  if (emojiOwner !== undefined && emojiOwner.id !== found.id) {
    await reply(interaction, `${emoji} is already the emoji of **${emojiOwner.name}**.`);
    return;
  }

  // Renames and a resync: past Discord's 3-second reply window.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const reason = `/game edit by ${user.tag}`;
  // Renames whatever doesn't match yet, so running the same edit again repairs a failed one.
  const steps: BestEffortStep[] = [];
  const missing: string[] = [];
  if (found.roleOwned) {
    const role = guild.roles.cache.get(found.roleId);
    if (role === undefined) {
      missing.push(`game role \`${found.roleId}\``);
    } else if (role.name !== name) {
      steps.push({
        label: `rename <@&${role.id}>`,
        run: async () => {
          await role.setName(name, reason);
        },
      });
    }
  }
  for (const { categoryId, position } of store.getCategories(db, found.id)) {
    const category = guild.channels.cache.get(categoryId);
    const wanted = categoryName(emoji, name, position);
    if (category === undefined) {
      missing.push(`category \`${categoryId}\``);
    } else if (category.name !== wanted) {
      steps.push({
        label: `rename <#${categoryId}>`,
        run: async () => {
          await category.setName(wanted, reason);
        },
      });
    }
  }
  const failed = await runBestEffort(steps);
  store.updateGame(db, found.id, { emoji, name });
  const resync =
    emoji === found.emoji ? null : await resyncUsers(guild, store.getSyncUserIds(db, found.id));

  const lines = [
    `Updated ${emoji} **${name}** (\`${found.slug}\`).`,
    `Renamed: ${steps.length - failed.length} of ${steps.length}`,
    ...(resync === null ? [] : [`Resynced: ${resync.synced} members`]),
    ...(missing.length === 0 ? [] : ["", "Missing from the server:", ...missing]),
    ...(failed.length + (resync?.failed.length ?? 0) === 0
      ? []
      : ["", "Failed:", ...failed, ...(resync?.failed ?? [])]),
  ];
  await reply(interaction, lines.join("\n"));
  await logAction(guild, logEmbed("Game edited", user.id, lines.join("\n")));
}

/** Reads the game fresh; `/decision confirm` calls it again and runs only if the preview is the same. */
function prepareDelete(guild: Guild, slug: string, userTag: string): Prepare {
  return async () => {
    const { db, store } = await loadStore();
    const found = store.getGameBySlug(db, slug);
    if (found === undefined) {
      return { error: `No game with slug "${slug}".` };
    }
    const base = store.getFootprint(db, found);

    // A linked role survives the delete, so the members holding it need the full member list.
    let holders: GuildMember[] = [];
    if (!found.roleOwned) {
      await retryOnGatewayRateLimit(async () => await guild.members.fetch());
      holders = [...(guild.roles.cache.get(found.roleId)?.members.values() ?? [])];
    }
    const categories = new Set(base.categoryIds);
    const teamChannels = new Set(base.teams.flatMap((t) => [t.textChannelId, t.voiceChannelId]));
    const strayChannelIds = guild.channels.cache
      .filter((c) => c.parentId !== null && categories.has(c.parentId) && !teamChannels.has(c.id))
      .map((c) => c.id)
      .toSorted();
    const footprint = { ...base, roleHolders: holders.length, strayChannelIds };

    return {
      preview: formatDeletePreview(footprint),
      run: async () => {
        const reason = `/game delete by ${userTag}`;
        const steps = [
          ...holders.map((member) =>
            removal(`remove <@&${found.roleId}> from <@${member.id}>`, async () =>
              member.roles.remove(found.roleId, reason),
            ),
          ),
          ...base.teams.flatMap((team) => [
            removal(`delete <#${team.textChannelId}>`, async () =>
              guild.channels.delete(team.textChannelId, reason),
            ),
            removal(`delete <#${team.voiceChannelId}>`, async () =>
              guild.channels.delete(team.voiceChannelId, reason),
            ),
            removal(`delete <@&${team.roleId}>`, async () =>
              guild.roles.delete(team.roleId, reason),
            ),
          ]),
          ...base.categoryIds.map((id) =>
            removal(`delete <#${id}>`, async () => guild.channels.delete(id, reason)),
          ),
          removal(`delete <@&${found.managerRoleId}>`, async () =>
            guild.roles.delete(found.managerRoleId, reason),
          ),
          ...(found.roleOwned
            ? [
                removal(`delete <@&${found.roleId}>`, async () =>
                  guild.roles.delete(found.roleId, reason),
                ),
              ]
            : []),
        ];
        const failed = await runBestEffort(steps);
        if (failed.length > 0) {
          throw new Error(
            `${failed.length} of ${steps.length} Discord calls failed, so the game is kept. ` +
              `Fix them and run the delete again:\n${failed.join("\n")}`,
          );
        }

        store.deleteGame(db, found.id);
        const resync = await resyncUsers(guild, base.syncUserIds);
        return [
          `Deleted ${found.emoji} **${found.name}** (\`${slug}\`) with ${base.teams.length} teams and ${base.categoryIds.length} categories.`,
          ...(holders.length === 0
            ? []
            : [`Unlinked <@&${found.roleId}> from ${holders.length} members.`]),
          `Resynced: ${resync.synced} members`,
          ...(resync.failed.length === 0 ? [] : ["", "Failed:", ...resync.failed]),
        ].join("\n");
      },
      summary: `delete game ${slug}`,
    };
  };
}

async function remove(interaction: Interaction) {
  const slug = interaction.options.getString("game", true);
  // Reading every member for the preview can take a while.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await decisions.propose(
    interaction.user.id,
    prepareDelete(interaction.guild, slug, interaction.user.tag),
  );
  await replyInChunks(interaction, "error" in result ? result.error : formatProposal(result));
}

/** The game and the linked student behind `user`, for /game mgr; replies if there's no such game. */
async function findManagerTarget(interaction: Interaction) {
  const lookup = await findGame(interaction);
  if (lookup === null) {
    return null;
  }
  const { db, found, store } = lookup;
  const user = interaction.options.getUser("user", true);
  const { getLinkByUser } = await import("../../lib/link-store.js");
  const link = getLinkByUser(db, user.id);
  const target =
    link === undefined
      ? null
      : { studentId: link.studentId, ...store.getManagerFacts(db, link.studentId, found.id) };
  return { db, gameId: found.id, label: gameLabel(found), store, target, userId: user.id };
}

/** Syncs the `user` member after a /game mgr change; the reply lines, as /link gives them. */
async function syncLines(interaction: Interaction, userId: string): Promise<string[]> {
  const member = interaction.options.getMember("user");
  if (member === null) {
    return ["Not in the server: they're synced when they join."];
  }
  const { syncMember } = await import("../../lib/member-state.js");
  const result = await syncMember(member);
  return result.linked ? formatSyncResult(userId, result.plan, result.failed) : [];
}

async function logManager(
  interaction: Interaction,
  title: string,
  fields: { userId: string; studentId: string; label: string },
) {
  await logAction(
    interaction.guild,
    new EmbedBuilder()
      .setTitle(title)
      .setColor(0x58_65_f2)
      .addFields(
        { inline: true, name: "Admin", value: `<@${interaction.user.id}>` },
        { inline: true, name: "Member", value: `<@${fields.userId}>` },
        { inline: true, name: "Student ID", value: fields.studentId },
        { name: "Game", value: fields.label },
      )
      .setTimestamp(),
  );
}

async function assign(interaction: Interaction) {
  // Syncing roles and the nickname can pass Discord's 3-second reply window.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const t = await findManagerTarget(interaction);
  if (t === null) {
    return;
  }
  const check = checkAssign(t.userId, t.label, t.target);
  if ("error" in check) {
    await reply(interaction, check.error);
    return;
  }
  const lines = [
    check.same ? "Already assigned." : `Assigned <@${t.userId}> to manage ${t.label}.`,
  ];
  if (!check.same) {
    // No await since the checks above, so nothing else can assign the pair in between.
    t.store.assignManager(t.db, check.studentId, t.gameId);
    await logManager(interaction, "Game manager assigned", { ...t, studentId: check.studentId });
  }
  lines.push(...(await syncLines(interaction, t.userId)));
  await replyInChunks(interaction, lines.join("\n"));
}

async function unassign(interaction: Interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const t = await findManagerTarget(interaction);
  if (t === null) {
    return;
  }
  const check = checkUnassign(t.userId, t.label, t.target);
  if ("error" in check) {
    await reply(interaction, check.error);
    return;
  }
  t.store.unassignManager(t.db, check.studentId, t.gameId);
  await logManager(interaction, "Game manager unassigned", { ...t, studentId: check.studentId });
  const lines = [`Unassigned <@${t.userId}> from ${t.label}.`];
  lines.push(...(await syncLines(interaction, t.userId)));
  await replyInChunks(interaction, lines.join("\n"));
}

const gameOption = (opt: SlashCommandStringOption) =>
  opt.setName("game").setDescription("The game.").setRequired(true).setAutocomplete(true);

const userOption = (opt: SlashCommandUserOption) =>
  opt.setName("user").setDescription("The linked staff member.").setRequired(true);

const data = new SlashCommandBuilder()
  .setName("game")
  .setDescription("(Admin) Create, edit and delete games, and assign their managers.")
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
  )
  .addSubcommand((sub) =>
    sub
      .setName("edit")
      .setDescription("Rename a game or change its emoji. The slug can't change.")
      .addStringOption(gameOption)
      .addStringOption((opt) => opt.setName("name").setDescription("New display name."))
      .addStringOption((opt) =>
        opt.setName("emoji").setDescription("New unicode emoji; members' nicknames follow."),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("delete")
      .setDescription("Delete a game, its teams, channels and roles. Asks for /decision confirm.")
      .addStringOption(gameOption),
  )
  .addSubcommandGroup((group) =>
    group
      .setName("mgr")
      .setDescription("Assign and unassign game managers.")
      .addSubcommand((sub) =>
        sub
          .setName("assign")
          .setDescription("Make a linked staff member a manager of a game, then sync them.")
          .addUserOption(userOption)
          .addStringOption(gameOption),
      )
      .addSubcommand((sub) =>
        sub
          .setName("unassign")
          .setDescription("Remove a manager from a game, then sync them.")
          .addUserOption(userOption)
          .addStringOption(gameOption),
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
    const handlers = {
      create,
      delete: remove,
      edit,
      "mgr assign": assign,
      "mgr unassign": unassign,
    };
    const group = interaction.options.getSubcommandGroup();
    const sub = interaction.options.getSubcommand(true);
    const key = (group === null ? sub : `${group} ${sub}`) as keyof typeof handlers;
    await handlers[key](interaction);
  },
};

export default game;
