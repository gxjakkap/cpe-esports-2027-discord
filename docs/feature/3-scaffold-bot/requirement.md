# Requirement: scaffold the bot

Scope and removals are listed in [#3](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/3).
Design: [Repository and tooling](../1-initial-design/init-design.md#repository-and-tooling) and
[Command registration and permissions](../1-initial-design/init-design.md#command-registration-and-permissions).

## Behaviour

- On start the bot logs in, sets a presence, and loads every command, event and component found on
  disk.
- `bun run deploy` pushes all commands to `DISCORD_GUILD_ID` only. There is no global deploy.
- `bun run start` deploys only when the command definitions changed since the last deploy.

## Commands

| command           | who           | behaviour                                                                         |
| ----------------- | ------------- | --------------------------------------------------------------------------------- |
| `/ping`           | everyone      | replies with round-trip and WebSocket latency                                     |
| `/version`        | everyone      | embed: commit, commit message, committer, build date, `APP_ENV`; links the commit |
| `/help`           | Administrator | ephemeral list of every command, split over several messages past 2000 characters |
| `/sendmessage`    | Administrator | posts text as the bot in the given or current channel; `\n` becomes a line break  |
| `/sethoneypot`    | Administrator | stores a honeypot channel and a log channel, warns about missing bot permissions  |
| `/removehoneypot` | Administrator | clears the honeypot                                                               |

Admin commands are hidden from members without Administrator.

## Honeypot

- Any message in the honeypot channel from a non-bot member without Administrator gets the author
  banned, the message deleted and a log embed posted to the honeypot log channel.
- A burst of messages from one user produces one ban and one log entry; every message is deleted.
- A failed ban is still logged, with the reason.
- `/sethoneypot` rejects the same channel for both, and rejects the verify channel.
- The separate honeypot log channel stays until #5 moves logging to `logChannel`.

## Not in this ticket

- Verify-channel moderation, `/settings`, `/setup` (#5). Drizzle (#4). Docker, CI, README (#18).
- The `adminRole` exemption is dropped: only the Administrator permission exempts.

## Env

| variable                                                            | required | default               |
| ------------------------------------------------------------------- | -------- | --------------------- |
| `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`            | yes      |                       |
| `DISCORD_DB_PATH`                                                   | no       | `data/discord.sqlite` |
| `APP_ENV`                                                           | no       | `staging`             |
| `COMMIT_SHA`, `COMMIT_MSG`, `BUILD_TRIGGERED_BY`, `BUILD_TIMESTAMP` | no       | `unknown`             |

A missing required variable stops the bot at start with a clear error.

## Done when

- `vp check`, the type check and `vp test` pass.
- The bot logs in and answers `/ping` in a test guild.
