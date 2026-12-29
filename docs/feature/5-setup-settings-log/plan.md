# Plan: /setup, typed /settings, action log, verify channel and prompt

## Order of work

Each step was one commit.

1. `src/lib/settings-keys.ts` (no DB import, so tests can load it): the channel and role key lists,
   `missingSettingMessage`, `formatSetting`, `validateChannelSetting` for the honeypot rule, and
   `channelPermissionWarnings`, a per-key table of required permissions that replaces
   `honeypotPermissionWarnings`.
2. `/settings` (`set-channel`, `get`, `list`, `clear`) in `src/interactions/commands/settings.ts`.
   Replies send no mentions (`allowedMentions: { parse: [] }`), so `public` never pings a role.
3. `src/lib/action-log.ts`: `logAction(guild, embed)` loads the settings store lazily, never throws,
   and warns on the console when it can't post. `messageCreate` sends the honeypot embed through it.
   Same commit: delete `/sethoneypot` and `/removehoneypot`, and drop `HONEYPOT_*_KEY`,
   `validateHoneypotChannels` and `honeypotPermissionWarnings` from `honeypot.ts`. They go together
   so no commit leaves the honeypot logging to a key nothing sets.
4. `src/lib/moderate-verify-channel.ts`, ported with the Administrator permission in place of
   `adminRole`. `messageCreate` checks it when the honeypot didn't act.
5. `/setup` in `src/interactions/commands/setup.ts`. `validateSetupRoles` (tested) rejects
   `@everyone`, managed roles and one role for both. A stored role counts as present while it is in
   the guild's role cache, which the Guilds intent keeps complete.
6. `/verifyprompt` in `src/interactions/commands/verifyprompt.ts`. `buildVerifyPrompt` (tested) holds
   the Thai text. A deleted or unpostable `verifyChannel` fails with a message to reset it.
7. Docs: `init-design.md` and this plan.

## Tests

`settings-keys`, `action-log` (settings store mocked with `vi.mock`), `moderate-verify-channel`,
`setup` and `verifyprompt`, all under `src/__test__/`.

## Changes from the reference

| reference (bmhk-2026)                             | here                                                 |
| ------------------------------------------------- | ---------------------------------------------------- |
| `/settings set key value` (free text)             | `set-channel` with a fixed key choice and a channel  |
| `/setup` only stores given role IDs               | also keeps or creates `Participant` and `Staff`      |
| `adminRole` exempts from verify moderation        | the Administrator permission only                    |
| `/createverifyprompt` with message, type, channel | `/verifyprompt`: fixed Thai embed in `verifyChannel` |
| honeypot logs to `honeypotLogChannel`             | shared `logChannel` through `logAction`              |

## Checks

- `bun run check`, `bun run check-types`, `bun run test`.
- By hand in a test guild: the "Done when" list in [requirement.md](requirement.md#done-when).
