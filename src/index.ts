import { GatewayIntentBits, Partials } from "discord.js";
import { env } from "./env.js";
import { getDb } from "./lib/db.js";
import { loadEvents } from "./loaders/events.js";
import { loadInteractions } from "./loaders/interactions.js";
import { startOAuthServer, stubOnSignIn } from "./lib/oauth-server.js";
import { BotClient } from "./types.js";

const client = new BotClient({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Channel],
});

loadEvents(client);
loadInteractions(client);

// Opening the database applies pending migrations; a failure throws here, before login.
getDb();

// The KMUTT sign-in callback. #13 replaces the stub with the verify flows.
startOAuthServer(stubOnSignIn);

await client.login(env.DISCORD_TOKEN);
