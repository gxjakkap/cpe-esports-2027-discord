import {
  type ChatInputCommandInteraction,
  EmbedBuilder,
  type Guild,
  type GuildMember,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type SlashCommandStringOption,
} from "discord.js";
import { logAction } from "../../lib/action-log.js";
import { errorText, removal, reply, resyncUsers } from "../../lib/admin-command.js";
import { runBestEffort } from "../../lib/best-effort.js";
import { decisions, formatProposal, type Prepare, replyInChunks } from "../../lib/decisions.js";
import { formatDeletePreview, formatOverlaps } from "../../lib/department-rules.js";
import { retryOnGatewayRateLimit } from "../../lib/gateway-retry.js";
import { linkedRoleProblem, parseName, parseSlug } from "../../lib/game-rules.js";
import type { Command } from "../../types.js";

// Design: docs/feature/9-departments/requirement.md.

type Interaction = ChatInputCommandInteraction<"cached">;

const CHOICE_NAME_LIMIT = 100;

// Loaded lazily (not a top-level import) so this module stays importable
// without pulling in bun:sqlite; see src/lib/db.ts.
async function loadStore() {
  const { getDb } = await import("../../lib/db.js");
  const { isRoleInUse } = await import("../../lib/game-store.js");
  return { db: getDb(), isRoleInUse, store: await import("../../lib/department-store.js") };
}

function logEmbed(title: string, userId: string, detail: string): EmbedBuilder {
  return new EmbedBuilder()
    .setTitle(title)
    .setColor(0x58_65_f2)
    .addFields(
      { inline: true, name: "Admin", value: `<@${userId}>` },
      { name: "Department", value: detail },
    )
    .setTimestamp();
}

async function create(interaction: Interaction) {
  const { guild, options, user } = interaction;
  const name = parseName(options.getString("name", true));
  const slug = parseSlug(options.getString("slug", true));
  if ("error" in name || "error" in slug) {
    await reply(interaction, "error" in name ? name.error : (slug as { error: string }).error);
    return;
  }
  const barred = options.getBoolean("barred", true);
  const linked = options.getRole("role");

  const { db, isRoleInUse, store } = await loadStore();
  if (store.getDepartmentBySlug(db, slug.value) !== undefined) {
    await reply(interaction, `The slug \`${slug.value}\` is already taken.`);
    return;
  }
  if (linked !== null) {
    const problem = linkedRoleProblem(guild.id, linked, isRoleInUse(db, linked.id), "department");
    if (problem !== null) {
      await reply(interaction, problem);
      return;
    }
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let role = linked;
  try {
    if (role === null) {
      role = await guild.roles.create({
        name: name.value,
        permissions: [],
        reason: `/department create by ${user.tag}`,
      });
    }
    store.createDepartment(db, {
      barred,
      name: name.value,
      roleId: role.id,
      roleOwned: linked === null,
      slug: slug.value,
    });
  } catch (error) {
    if (linked === null && role !== null) {
      await role.delete("/department create failed").catch((cleanupError: unknown) => {
        console.error("[department] couldn't clean up after a failed create:", cleanupError);
      });
    }
    await reply(interaction, `Couldn't create the department: ${errorText(error)}`);
    return;
  }

  const lines = [
    `Created **${name.value}** (\`${slug.value}\`).`,
    `Role: <@&${role.id}> (${linked === null ? "created" : "linked"})`,
    `Barred: ${barred ? "yes, its staff may not compete" : "no"}`,
  ];
  await reply(interaction, lines.join("\n"));
  await logAction(guild, logEmbed("Department created", user.id, lines.join("\n")));
}

/** Looks up the `department` option, replying if there's no such department. */
async function findDepartment(interaction: Interaction) {
  const slug = interaction.options.getString("department", true);
  const { db, store } = await loadStore();
  const found = store.getDepartmentBySlug(db, slug);
  if (found === undefined) {
    await reply(interaction, `No department with slug "${slug}".`);
    return null;
  }
  return { db, found, store };
}

async function edit(interaction: Interaction) {
  const { guild, options, user } = interaction;
  const rawName = options.getString("name");
  const barred = options.getBoolean("barred");
  if (rawName === null && barred === null) {
    await reply(interaction, "Give a new `name`, a `barred` value, or both.");
    return;
  }
  const newName = rawName === null ? null : parseName(rawName);
  if (newName !== null && "error" in newName) {
    await reply(interaction, newName.error);
    return;
  }
  const lookup = await findDepartment(interaction);
  if (lookup === null) {
    return;
  }
  const { db, found, store } = lookup;
  const name = newName?.value ?? found.name;

  // A rename and a possibly long overlap report: past Discord's 3-second reply window.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const lines = [`Updated **${name}** (\`${found.slug}\`).`];
  if (name !== found.name) {
    lines.push(`Name: ${found.name} → ${name}`);
  }
  // Renames whenever the owned role doesn't match, so running the same edit again repairs a
  // failed rename.
  if (found.roleOwned) {
    const role = guild.roles.cache.get(found.roleId);
    if (role === undefined) {
      lines.push(`Role \`${found.roleId}\` is missing from the server.`);
    } else if (role.name !== name) {
      try {
        await role.setName(name, `/department edit by ${user.tag}`);
        lines.push(`Renamed <@&${role.id}>.`);
      } catch (error) {
        lines.push(`Failed to rename <@&${role.id}>: ${errorText(error)}`);
      }
    }
  }
  if (barred !== null) {
    lines.push(
      barred === found.barred
        ? `Barred: already ${barred ? "yes" : "no"}, unchanged`
        : `Barred: now ${barred ? "yes" : "no"}`,
    );
  }
  store.updateDepartment(db, found.id, { barred: barred ?? found.barred, name });

  const report =
    barred === true && !found.barred
      ? ["", formatOverlaps(name, store.getOverlaps(db, found.id))]
      : [];
  await replyInChunks(interaction, [...lines, ...report].join("\n"));
  await logAction(guild, logEmbed("Department edited", user.id, lines.join("\n")));
}

/** Reads the department fresh; `/decision confirm` calls it again and runs only if the preview is the same. */
function prepareDelete(guild: Guild, slug: string, userTag: string): Prepare {
  return async () => {
    const { db, store } = await loadStore();
    const found = store.getDepartmentBySlug(db, slug);
    if (found === undefined) {
      return { error: `No department with slug "${slug}".` };
    }
    const base = store.getFootprint(db, found);

    // A linked role survives the delete, so the members holding it need the full member list.
    let holders: GuildMember[] = [];
    if (!found.roleOwned) {
      await retryOnGatewayRateLimit(async () => await guild.members.fetch());
      holders = [...(guild.roles.cache.get(found.roleId)?.members.values() ?? [])];
    }

    return {
      preview: formatDeletePreview({ ...base, roleHolders: holders.length }),
      run: async () => {
        const reason = `/department delete by ${userTag}`;
        // Sync only strips roles the DB still knows, so a linked role comes off members here.
        const steps = found.roleOwned
          ? [
              removal(`delete <@&${found.roleId}>`, async () =>
                guild.roles.delete(found.roleId, reason),
              ),
            ]
          : holders.map((member) =>
              removal(`remove <@&${found.roleId}> from <@${member.id}>`, async () =>
                member.roles.remove(found.roleId, reason),
              ),
            );
        const failed = await runBestEffort(steps);
        if (failed.length > 0) {
          throw new Error(
            `${failed.length} of ${steps.length} Discord calls failed, so the department is kept. ` +
              `Fix them and run the delete again:\n${failed.join("\n")}`,
          );
        }

        store.deleteDepartment(db, found.id);
        const resync = await resyncUsers(guild, base.syncUserIds);
        return [
          `Deleted **${found.name}** (\`${slug}\`) and its ${base.staffRows} staff rows.`,
          ...(holders.length === 0
            ? []
            : [`Unlinked <@&${found.roleId}> from ${holders.length} members.`]),
          `Resynced: ${resync.synced} members`,
          ...(resync.failed.length === 0 ? [] : ["", "Failed:", ...resync.failed]),
        ].join("\n");
      },
      summary: `delete department ${slug}`,
    };
  };
}

async function remove(interaction: Interaction) {
  const slug = interaction.options.getString("department", true);
  // Reading every member for the preview can take a while.
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await decisions.propose(
    interaction.user.id,
    prepareDelete(interaction.guild, slug, interaction.user.tag),
  );
  await replyInChunks(interaction, "error" in result ? result.error : formatProposal(result));
}

const departmentOption = (opt: SlashCommandStringOption) =>
  opt
    .setName("department")
    .setDescription("The department.")
    .setRequired(true)
    .setAutocomplete(true);

const data = new SlashCommandBuilder()
  .setName("department")
  .setDescription("(Admin) Create, edit and delete staff departments.")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((sub) =>
    sub
      .setName("create")
      .setDescription("Create a staff department with its role.")
      .addStringOption((opt) =>
        opt.setName("name").setDescription("Display name, such as เทคนิค.").setRequired(true),
      )
      .addStringOption((opt) =>
        opt
          .setName("slug")
          .setDescription("Short ID used in the staff CSV: a-z, 0-9 and -. Can't change.")
          .setRequired(true),
      )
      .addBooleanOption((opt) =>
        opt
          .setName("barred")
          .setDescription("True if the department's staff may not compete.")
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
      .setDescription("Rename a department or change whether it is barred. The slug can't change.")
      .addStringOption(departmentOption)
      .addStringOption((opt) => opt.setName("name").setDescription("New display name."))
      .addBooleanOption((opt) =>
        opt
          .setName("barred")
          .setDescription("True if its staff may not compete; lists who now conflicts."),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("delete")
      .setDescription("Delete a department and its staff rows. Asks for /decision confirm.")
      .addStringOption(departmentOption),
  );

const department: Command = {
  async autocomplete(interaction) {
    const { db, store } = await loadStore();
    const found = store.searchDepartments(db, interaction.options.getFocused());
    await interaction.respond(
      found.map((d) => ({
        name: `${d.name} (${d.slug})`.slice(0, CHOICE_NAME_LIMIT),
        value: d.slug,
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
    const handlers = { create, delete: remove, edit };
    const sub = interaction.options.getSubcommand(true) as keyof typeof handlers;
    await handlers[sub](interaction);
  },
};

export default department;
