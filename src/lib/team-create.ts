// Creates a team's role and private channels. The import (#11) loads this lazily (it pulls in
// bun:sqlite through the stores). Design: docs/feature/10-team-commands/requirement.md.
import { ChannelType, type Guild, PermissionFlagsBits } from "discord.js";
import { privateOverwrites } from "./admin-command.js";
import type { Db } from "./db.js";
import { categoryName } from "./game-rules.js";
import { type Game, getCategories } from "./game-store.js";
import { parseTeamName, pickCategory, teamRoleName, teamSlug } from "./team-rules.js";
import { getTeam, insertTeam, type Team } from "./team-store.js";

/** Creates the team in Discord and stores it. On error, deletes what it created and rethrows. */
export async function createTeam(
  db: Db,
  guild: Guild,
  game: Game,
  rawName: string,
  reason: string,
): Promise<Team> {
  const parsed = parseTeamName(rawName);
  if ("error" in parsed) {
    throw new Error(parsed.error);
  }
  const name = parsed.value;
  if (getTeam(db, game.id, name) !== undefined) {
    throw new Error(`${game.name} already has a team named ${name}.`);
  }

  const categories = getCategories(db, game.id).map(({ categoryId, position }) => {
    if (!guild.channels.cache.has(categoryId)) {
      throw new Error(`Category <#${categoryId}> of ${game.name} is missing from the server.`);
    }
    const children = guild.channels.cache.filter((c) => c.parentId === categoryId).size;
    return { categoryId, children, position };
  });
  const position = pickCategory(categories);

  const created: { delete: (reason?: string) => Promise<unknown> }[] = [];
  try {
    let parent = categories.find((c) => c.position === position)?.categoryId;
    let overflow: { position: number; categoryId: string } | undefined;
    if (parent === undefined) {
      const category = await guild.channels.create({
        name: categoryName(game.emoji, game.name, position),
        permissionOverwrites: privateOverwrites(guild),
        reason,
        type: ChannelType.GuildCategory,
      });
      created.push(category);
      parent = category.id;
      overflow = { categoryId: category.id, position };
    }

    const role = await guild.roles.create({
      name: teamRoleName(game.slug, name),
      permissions: [],
      reason,
    });
    created.push(role);
    // Nothing else: the Staff role gets no access, so staff who compete can't see opponents.
    const permissionOverwrites = [
      ...privateOverwrites(guild),
      { allow: [PermissionFlagsBits.ViewChannel], id: role.id },
      { allow: [PermissionFlagsBits.ViewChannel], id: game.managerRoleId },
    ];
    const text = await guild.channels.create({
      name: teamSlug(name),
      parent,
      permissionOverwrites,
      reason,
      type: ChannelType.GuildText,
    });
    created.push(text);
    const voice = await guild.channels.create({
      name,
      parent,
      permissionOverwrites,
      reason,
      type: ChannelType.GuildVoice,
    });
    created.push(voice);

    return insertTeam(
      db,
      { gameId: game.id, name, roleId: role.id, textChannelId: text.id, voiceChannelId: voice.id },
      overflow,
    );
  } catch (error) {
    for (const resource of created.toReversed()) {
      // eslint-disable-next-line no-await-in-loop -- a few deletes, in order
      await resource.delete("team create failed").catch((cleanupError: unknown) => {
        console.error("[team] couldn't clean up after a failed create:", cleanupError);
      });
    }
    throw error;
  }
}
