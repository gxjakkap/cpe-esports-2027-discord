# Requirement: SQLite + Drizzle schema and migrate-on-boot

Scope: [#4](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/4). Design:
[Data model](../1-initial-design/init-design.md#data-model) and
[Repository and tooling](../1-initial-design/init-design.md#repository-and-tooling).

## Behaviour

- On start, before logging in to Discord, the bot opens `DISCORD_DB_PATH` (creating the file and its
  folder if missing) and applies any migration it hasn't applied yet.
- A fresh file gets the whole schema. A file already on an older migration gets only the newer ones.
  A file that is up to date is left alone.
- If a migration fails, the bot exits with the error and does not log in.
- Foreign keys are enforced on every connection, so deleting a game or department removes the rows
  that hang off it.
- The settings store keeps its behaviour (`get`, `set` as an upsert, `remove`, `list` sorted by key),
  so the honeypot commands work unchanged.

## Rules the database enforces

| rule                                                      | enforced by                                 |
| --------------------------------------------------------- | ------------------------------------------- |
| one link per student ID                                   | `links.student_id` primary key              |
| one link per Discord user                                 | `links.discord_user_id` unique              |
| unique game slug, unique department slug                  | unique columns                              |
| one team name per game                                    | unique (`game_id`, `name`)                  |
| one row per (student, game) and per (student, department) | composite primary keys                      |
| one nickname and alumni flag per student                  | one `participants` row per student          |
| an alumni participant has a secret                        | check: `alumni = 0 or secret_hash not null` |

Violating any of these fails the write with a constraint error; callers in later tickets turn that into a
user-facing message.

## Old databases

Databases created by #3 have a `settings` table but no migration history, so the first migration can't
apply to them. Nothing is deployed yet: delete `data/discord.sqlite` once after pulling this change.
The honeypot channels then need setting again with `/sethoneypot`.

## Not in this ticket

- Queries for games, teams, rosters, links and alumni attempts. Each feature ticket writes its own.
- The Docker image copying the migrations folder (#18).

## Done when

- `bun run check`, `bun run check-types` and `bun run test` pass.
- The DB self-check passes: a fresh database migrates, migrating again changes nothing, and each rule
  above rejects a violating write.
- The bot starts on a fresh `DISCORD_DB_PATH` and `/sethoneypot` and `/removehoneypot` still work.
