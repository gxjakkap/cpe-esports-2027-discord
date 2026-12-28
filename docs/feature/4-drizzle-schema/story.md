# Story: SQLite + Drizzle schema and migrate-on-boot

Issue: [#4](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/4).

As the developer of the bot, I want every table the bot needs defined once, in typed Drizzle code,
with migrations applied when the bot starts, so that later tickets (games, teams, imports,
onboarding) only write queries, and so that the deployed database upgrades itself on each release
without manual SQL.

- Nothing changes for members or admins. The honeypot keeps working on the new settings table.
- The database enforces the design's uniqueness rules itself, so a bug in a later ticket can't link one
  student ID to two Discord accounts.
