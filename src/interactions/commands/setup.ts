import { MessageFlags, PermissionFlagsBits, type Role, SlashCommandBuilder } from "discord.js";
import type { RoleKey } from "../../lib/settings-keys.js";
import type { Command } from "../../types.js";

const BASE_ROLES = [
  { key: "participantRole", name: "Participant", option: "participant" },
  { key: "staffRole", name: "Staff", option: "staff" },
] as const satisfies { key: RoleKey; name: string; option: string }[];

/** Rejects roles the bot can't use as a base role. Null when the given roles are fine. */
export function validateSetupRoles(
  guildId: string,
  given: (Pick<Role, "id" | "managed" | "name"> | null)[],
): string | null {
  const roles = given.filter((role) => role !== null);
  for (const role of roles) {
    if (role.id === guildId) {
      return "`@everyone` can't be a base role.";
    }
    if (role.managed) {
      return `**${role.name}** is managed by a bot or an integration, so it can't be a base role.`;
    }
  }
  if (roles.length === 2 && roles[0]?.id === roles[1]?.id) {
    return "Participant and Staff must be different roles.";
  }
  return null;
}

const data = new SlashCommandBuilder()
  .setName("setup")
  .setDescription("(Admin) Create or link the Participant and Staff roles.")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
for (const { name, option } of BASE_ROLES) {
  data.addRoleOption((opt) =>
    opt.setName(option).setDescription(`Existing role to use as ${name}; created if left out.`),
  );
}

const setup: Command = {
  data,
  async execute(interaction) {
    if (!interaction.inCachedGuild()) {
      await interaction.reply({
        content: "This command can only be run in a server.",
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const { guild } = interaction;
    const given = BASE_ROLES.map(({ option }) => interaction.options.getRole(option));
    const problem = validateSetupRoles(guild.id, given);
    if (problem !== null) {
      await interaction.reply({ content: problem, flags: MessageFlags.Ephemeral });
      return;
    }

    // Role creation can take a moment; defer so the interaction doesn't expire.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    // Loaded lazily (not a top-level import) so this module stays importable
    // without pulling in bun:sqlite; see src/lib/db.ts.
    const { getSettingsStore } = await import("../../lib/settings-store.js");
    const store = getSettingsStore();

    const lines: string[] = [];
    const warnings: string[] = [];
    for (const [i, { key, name }] of BASE_ROLES.entries()) {
      let role = given[i] ?? null;
      let outcome = "linked";
      if (role === null) {
        const storedId = store.get(key);
        // The Guilds intent keeps every role cached, so a cache miss means the role was deleted.
        role = storedId === null ? null : (guild.roles.cache.get(storedId) ?? null);
        outcome = "kept";
      }
      if (role === null) {
        // eslint-disable-next-line no-await-in-loop -- two roles, created in order
        role = await guild.roles.create({ name, permissions: [], reason: "/setup" });
        outcome = "created";
      }
      store.set(key, role.id);
      lines.push(`**${name}**: ${outcome} <@&${role.id}>`);
      if (!role.editable) {
        warnings.push(
          `<@&${role.id}> is above the bot's highest role, so the bot can't assign it.`,
        );
      }
    }

    if (warnings.length > 0) {
      lines.push("", "⚠️ Move the bot's role higher:", ...warnings);
    }
    await interaction.editReply({ allowedMentions: { parse: [] }, content: lines.join("\n") });
  },
};

export default setup;
