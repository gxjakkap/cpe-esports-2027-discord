/** Deploys every slash command to the participant guild (DISCORD_GUILD_ID). Never global. */
import { REST, Routes } from "discord.js";
import { commands } from "./commands.manifest.js";
import { env } from "./env.js";

const { DISCORD_CLIENT_ID: clientId, DISCORD_GUILD_ID: guildId, DISCORD_TOKEN: token } = env;

const payload = commands.map((cmd) => {
  console.log(`Loaded command: /${cmd.data.name}`);
  return cmd.data.toJSON();
});

console.log(`\nDeploying ${payload.length} command(s) to guild ${guildId}…`);
await new REST()
  .setToken(token)
  .put(Routes.applicationGuildCommands(clientId, guildId), { body: payload });
console.log(`Successfully deployed ${payload.length} command(s) to guild ${guildId}.`);
