import "dotenv/config";
import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

export const env = createEnv({
  emptyStringAsUndefined: true,
  runtimeEnv: process.env,
  server: {
    APP_ENV: z.enum(["staging", "production"]).default("staging"),
    BUILD_TIMESTAMP: z.string().default("unknown"),
    BUILD_TRIGGERED_BY: z.string().default("unknown"),
    COMMIT_MSG: z.string().default("unknown"),
    COMMIT_SHA: z.string().default("unknown"),
    DISCORD_CLIENT_ID: z.string().min(1),
    DISCORD_DB_PATH: z.string().min(1).default("data/discord.sqlite"),
    // The participant server: the only guild the bot works in, and where commands are deployed.
    DISCORD_GUILD_ID: z.string().min(1),
    DISCORD_TOKEN: z.string().min(1),
    // The single-tenant app registered in the KMUTT tenant (docs/feature/12-entra-sign-in/plan.md).
    ENTRA_CLIENT_ID: z.uuid(),
    ENTRA_CLIENT_SECRET: z.string().min(1),
    ENTRA_TENANT_ID: z.uuid(),
    // Port the OAuth callback server listens on; cloudflared forwards PUBLIC_BASE_URL to it.
    HTTP_PORT: z.coerce.number().int().positive().default(3000),
    OAUTH_STATE_SECRET: z.string().min(32),
    PUBLIC_BASE_URL: z.url(),
  },
  skipValidation: process.env.SKIP_ENV_VALIDATION === "true",
});
