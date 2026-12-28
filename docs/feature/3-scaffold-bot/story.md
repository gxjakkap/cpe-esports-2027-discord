# Story: scaffold the bot

Issue: [#3](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/3).

As the developer of the CPE Esports 2027 bot, I want a running single-package bot built from the
bmhk-2026 Discord app, so that every later ticket starts from working tooling, a working command
pipeline and a bot that logs in, instead of each one fighting the monorepo leftovers.

- Nothing in this ticket is new to members. It keeps the reference bot's generic admin tools
  (`/ping`, `/version`, `/help`, `/sendmessage`, the honeypot) working in the participant server.
- Everything that talked to the bmhk-2026 API server goes, because this bot has no server behind it.
