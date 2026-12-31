import { GatewayIntentBits, Partials } from "discord.js";
import { env } from "./env.js";
import { getDb } from "./lib/db.js";
import { loadEvents } from "./loaders/events.js";
import { loadInteractions } from "./loaders/interactions.js";
import { startOAuthServer } from "./lib/oauth-server.js";
import { createOnSignIn } from "./lib/verify.js";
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

await client.login(env.DISCORD_TOKEN);

// The KMUTT sign-in callback, started after login because the verify flow uses the client.
startOAuthServer(createOnSignIn(client));
