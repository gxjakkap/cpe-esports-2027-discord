# Plan: scaffold the bot

Ported from bmhk-2026 `apps/discord` at `origin/main`.

## Order of work

1. Tooling: `package.json`, `tsconfig.json`, `vite.config.ts` (oxfmt and oxlint defaults with
   type-aware lint, no Ultracite), `commitlint.config.js`, `.vite-hooks/`. `bun install` runs
   `vp config --no-agent`, which installs the hooks.
2. Core: `src/env.ts`, `src/types.ts` (no `guildScope`), loaders, manifest scripts, `index.ts` (no
   internal API), `ready` and `interactionCreate` events, `/ping`.
3. Deploy: `deploy-cmd.ts` does a single guild-scoped PUT to `DISCORD_GUILD_ID`.
   `deploy-if-changed.ts` loads env and the manifest lazily, so its test needs neither.
4. `/version` (`APP_ENV`, links to this repo), `/help`, `/sendmessage`, with `chunk-lines` and
   `format-help`.
5. Honeypot: `db.ts` and `settings-store.ts` on raw `bun:sqlite`, `honeypot.ts`,
   `messageCreate` (honeypot only), `/sethoneypot`, `/removehoneypot`.

## Changes from the reference

| reference                                         | here                                      |
| ------------------------------------------------- | ----------------------------------------- |
| `@bmhk-2026/env/discord`                          | `src/env.ts`; `DISCORD_GUILD_ID` required |
| `BMHK_ENV`                                        | `APP_ENV`                                 |
| main guild, staff guild or global deploy          | participant guild only                    |
| `messageCreate` also moderates the verify channel | honeypot only; #5 adds moderation         |
| `adminRole` setting exempts from the honeypot     | the Administrator permission only         |
| commitlint `scope-empty: always`                  | optional area                             |

## Checks

- `bun run check`, `bun run check-types`, `bun run test`.
- `SKIP_ENV_VALIDATION=true bun run src/lib/db.ts` and the same for `settings-store.ts`.
- Startup with a fake token loads every event and command, then fails at login on the token.
- Still to do by hand: log in with a real token and run `/ping` in a test guild.
