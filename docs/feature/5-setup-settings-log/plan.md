# Plan: /setup, typed /settings, action log, verify channel and prompt

Draft: kept in step with what gets built.

## Order of work

Each step is one commit.

1. `src/lib/settings-keys.ts` (no DB import, so tests can load it): the channel and role key lists,
   `missingSettingMessage(key)`, `validateChannelSetting(key, channelId, current)` for the honeypot
   rule, and `channelPermissionWarnings(key, access)`, which absorbs `honeypotPermissionWarnings`.
   Test in `src/__test__/settings-keys.test.ts`.
2. `/settings` (`set-channel`, `get`, `list`, `clear`) in `src/interactions/commands/settings.ts`.
   Delete `/sethoneypot` and `/removehoneypot`; remove `validateHoneypotChannels`,
   `honeypotPermissionWarnings` and `HONEYPOT_LOG_CHANNEL_KEY` from `honeypot.ts` and their tests.
3. `src/lib/action-log.ts`: `logAction(guild, embed)`, which loads the settings store lazily, never
   throws, and warns on the console when it can't post. `messageCreate` sends the honeypot embed
   through it.
4. Verify-channel moderation: port `shouldDeleteVerifyChannelMessage` from the reference into
   `src/lib/moderate-verify-channel.ts` (Administrator instead of `adminRole`), call it from
   `messageCreate` after the honeypot. Port its test.
5. `/setup` in `src/interactions/commands/setup.ts`. A pure `planBaseRole(given, storedExists)`
   returns `linked`, `kept` or `create`; the handler does the Discord calls. Test the pure part.
6. `/verifyprompt` in `src/interactions/commands/verifyprompt.ts`, with the Thai text as a constant.
7. Docs: update `init-design.md` (command table: `/setup` options, `/settings clear`, no
   `/sethoneypot` or `/removehoneypot`; "Kept from the reference bot") and this plan.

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
