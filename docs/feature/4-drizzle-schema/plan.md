# Plan: SQLite + Drizzle schema and migrate-on-boot

## Order of work

1. Add `drizzle-orm` (dependency) and `drizzle-kit` (dev dependency). Add `drizzle.config.ts`
   (dialect `sqlite`, `casing: "snake_case"`, schema `src/lib/schema.ts`, out `drizzle/`) and a
   `db:generate` script running `drizzle-kit generate`. `vite.config.ts` ignores `drizzle/` so the
   formatter leaves the generated files as they are.
2. Write `src/lib/schema.ts` (tables below), with camelCase fields mapped to snake_case columns. It
   imports `drizzle-orm` but not `bun:sqlite`, so tests under Node can import it.
3. Generate the first migration (`drizzle/0000_init.sql`) and commit it unedited.
4. Rewrite `src/lib/db.ts`: `createDb(path)` opens `bun:sqlite`, runs `PRAGMA foreign_keys = ON`,
   wraps it with `drizzle-orm/bun-sqlite` (same `snake_case` casing) and applies migrations from
   `drizzle/` (resolved from `import.meta.dirname`, not the working directory). It returns a `Db`,
   whose `$client` is the raw `bun:sqlite` handle. `getDb()` stays lazy and memoised.
5. Call `getDb()` in `src/index.ts` before `client.login`, so migrations run at startup and a failure
   stops the bot.
6. Port `src/lib/settings-store.ts` to Drizzle queries on the `settings` table, keeping the
   `SettingsStore` interface. `createSqliteSettingsStore` becomes `createSettingsStore(db: Db)`, and
   its `CREATE TABLE` goes.
7. Self-checks under `import.meta.main` in `db.ts` and `settings-store.ts` (see Checks).

## Tables

Discord IDs (snowflakes) are `text`. Booleans are `integer` in boolean mode. "FK → x, cascade" means
`on delete cascade`.

| table               | columns                                                                                                         | keys and constraints                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `settings`          | `key`, `value`                                                                                                  | PK `key`                                                  |
| `games`             | `id` (autoincrement, gives creation order), `slug`, `name`, `emoji`, `role_id`, `role_owned`, `manager_role_id` | unique `slug`                                             |
| `game_categories`   | `game_id`, `position` (1 for the main category, 2, 3… for overflow), `category_id`                              | PK (`game_id`, `position`); FK `game_id` → games, cascade |
| `departments`       | `id`, `slug`, `name`, `barred` (default false), `role_id`, `role_owned`                                         | unique `slug`                                             |
| `teams`             | `id`, `game_id`, `name`, `role_id`, `text_channel_id`, `voice_channel_id`                                       | unique (`game_id`, `name`); FK `game_id` → games, cascade |
| `participants`      | `student_id`, `nickname`, `alumni` (default false), `secret_hash` (nullable)                                    | PK `student_id`; check alumni needs `secret_hash`         |
| `participant_games` | `student_id`, `game_id`, `team_id` (nullable)                                                                   | PK (`student_id`, `game_id`); FKs below                   |
| `staff`             | `student_id`, `nickname`                                                                                        | PK `student_id`                                           |
| `staff_departments` | `student_id`, `department_id`                                                                                   | PK (`student_id`, `department_id`); FKs cascade           |
| `game_managers`     | `student_id`, `game_id`                                                                                         | PK (`student_id`, `game_id`); FKs → staff, games, cascade |
| `links`             | `student_id`, `discord_user_id`                                                                                 | PK `student_id`; unique `discord_user_id`                 |
| `alumni_attempts`   | `discord_user_id`, `failed_count` (default 0)                                                                   | PK `discord_user_id`                                      |

`participant_games` FKs: `student_id` → participants, cascade; `game_id` → games, cascade;
`team_id` → teams, `on delete set null` (deleting a team clears it from its members' rows).

Choices:

- **`links` has no FK** to `participants` or `staff`. One student ID can be in both rosters and still
  has a single link, and `/link` must work for externals. Later tickets check the roster before
  linking.
- **Team belongs to the row's game** is checked in code, not by the DB. A composite FK would need
  `set null` on both columns, which would also clear `game_id`.
- **Lockout** is `failed_count >= 5`. `/alumni unlock` deletes the row. No separate flag.
- **Base role IDs** (`Participant`, `Staff`) stay in `settings`, written by `/setup` in #5.
- **No timestamps.** Nothing in the design reads them. Add a column with a migration when a feature
  needs one.

## Migrations

- Change `schema.ts`, run `bun run db:generate --name <what-changed>`, and commit the SQL and the
  `drizzle/meta` snapshot with the schema change. Running it again should print "No schema changes".
- `drizzle-kit push` is never used against the deployed database.

## Checks

- `bun run check`, `bun run check-types`, `bun run test`.
- `SKIP_ENV_VALIDATION=true bun run src/lib/db.ts`: migrates an in-memory DB; migrates a temp file
  twice (the second run is a no-op); inserts rows that break each rule from the requirement table and
  expects each to throw; deletes a game and checks that its teams, categories, participant rows and
  manager rows are gone.
- `SKIP_ENV_VALIDATION=true bun run src/lib/settings-store.ts`: the existing get, upsert, ordered
  list and remove checks, run against a migrated in-memory DB.
- By hand: start the bot on a fresh `DISCORD_DB_PATH`, then run `/sethoneypot` and `/removehoneypot`.
