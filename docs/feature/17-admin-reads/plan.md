# Plan: Admin reads: `/lookup` and `/unverified`

No schema change. Everything is a read of tables that exist since #4 and #11.

## Files

| file                                      | holds                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------ |
| `src/lib/lookup-rules.ts`                 | pure: `formatLookup`, `formatUnverified`, `ALUMNI_MAX_ATTEMPTS = 5` (#14 imports it) |
| `src/__test__/lookup-rules.test.ts`       | vitest for the above                                                                 |
| `src/lib/lookup-store.ts`                 | Drizzle reads; `import.meta.main` self-check                                         |
| `src/interactions/commands/lookup.ts`     | `/lookup`: option check, member fetch, reply                                         |
| `src/interactions/commands/unverified.ts` | `/unverified`: game option, autocomplete, reply                                      |

## `lookup-store.ts`

- `getLinkByUser(db, userId)`, `getLinkByStudent(db, studentId)`.
- `getFailedAttempts(db, userId)`: `alumni_attempts.failedCount`, 0 if no row.
- `getStudentRecord(db, studentId)`: the participant row with its games (game, team name,
  in-game name and identifier, by game id), and the staff row with its departments (name, barred)
  and managed games. `null` for a missing roster.
- `listUnverified(db, gameId?)`: unlinked participant rows (student ID, nickname, game, team), and,
  without `gameId`, unlinked staff with their departments. A left join on `links` where
  `discordUserId is null`.

## Discord calls

- `/lookup`: `guild.members.fetch(userId)` for the linked or given account; Unknown Member means
  left the server. A single-member fetch goes through REST, so no `retryOnGatewayRateLimit`.
- Both defer with the right ephemeral flag, then reply through `replyInChunks` (#6) with its
  `ephemeral` argument.

## Reused

| uses                                     | from         |
| ---------------------------------------- | ------------ |
| `replyInChunks` (and `chunkLines` in it) | #6, #10      |
| `getGameBySlug`, `searchGames`           | #8           |
| `plural`                                 | `game-rules` |

## Order of work

1. `lookup-rules.ts` and its tests.
1. `lookup-store.ts` and its self-check.
1. `/lookup`.
1. `/unverified` and autocomplete.
1. Design doc: `public?` on both rows, and exactly one of `user` and `student_id`.

One commit per step, each passing `check`, `check-types` and `test`.

## Checks

- `bun run test`: lookup text for participant only, staff only, both rosters, linked only, left the
  server, locked alumni; unverified text with and without a game, nobody unverified, a student in
  two games.
- `SKIP_ENV_VALIDATION=true bun run src/lib/lookup-store.ts`: record with games, teams,
  departments and managed games; link both ways; attempts with and without a row; unverified with
  and without a game filter.
- By hand in a test guild: `/lookup` by user and by ID, both and neither, a member who left;
  `/unverified` with and without `game`, with `public`.
