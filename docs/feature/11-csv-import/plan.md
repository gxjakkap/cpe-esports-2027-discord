# Plan: CSV roster import for participants and staff

Builds on #6 (`/decision`), #7 (sync), #8, #9 and #10 (`createTeam`).

## Files

| file                                      | holds                                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/lib/csv.ts`                          | pure: `parseCsv(text)` → records with their first line number, or an error                      |
| `src/lib/import-rules.ts`                 | pure: header mapping, `validateParticipants`, `validateStaff`, the diff, preview and error text |
| `src/__test__/csv.test.ts`                | vitest for the parser                                                                           |
| `src/__test__/import-rules.test.ts`       | vitest for every error kind, the diff and the preview                                           |
| `src/lib/import-source.ts`                | `fetchCsv`, `readCapped`, `parseSourceUrl`: HTTPS fetch with a timeout and the 1 MiB cap        |
| `src/__test__/import-source.test.ts`      | vitest for the above, with a stub `fetch`                                                       |
| `src/lib/import-store.ts`                 | reads the validation context, upserts in one transaction; `import.meta.main` self-check         |
| `src/interactions/commands/import.ts`     | the builder, reading the source, `prepare`, `run`                                               |
| `src/lib/schema.ts`, `drizzle/0002_*.sql` | `participant_games.inGameName` and `inGameIdentifier`, and their generated migration            |
| `src/lib/team-rules.ts`, `team-store.ts`  | the in-game name and identifier in `/team list` member lines                                    |

One schema change, in one migration: `participant_games.inGameName` and `inGameIdentifier`, both
`text().notNull().default("")`, and a unique key on (`gameId`, `inGameIdentifier`). SQLite can
only add a `NOT NULL` column that has a default; the import always writes a value, and no participant
rows exist before it ships. `participants.secretHash` and the `alumni` check already exist (#4).
No new dependency: Bun has no CSV parser, and the format is small enough to parse by hand.

## Pure core (`import-rules.ts`)

- `validateParticipants(records, ctx)` and `validateStaff(records, ctx)` return
  `{ errors: { line, message }[] }` or the normalized rows. `ctx` is plain data from the store:
  games and departments by slug, stored teams and rows by game, the stored participants (nickname,
  alumni flag), staff in barred departments, participant student IDs, managed games and links.
- Row checks run first; the cross-row checks (duplicates, conflicts, team casing, identifiers) run
  on the rows that passed them, so one bad field doesn't cascade into more errors.
- `diffParticipants(rows, ctx, secretUnchanged)` and `diffStaff(rows, ctx)` → added, updated and
  unchanged rows, teams to create, and the Discord IDs to resync. `secretUnchanged` is the set of students whose given secret matches
  the stored hash. The command works it out with `Bun.password.verify`, so the pure code never
  touches Bun.
- `formatPreview` keeps a stable order, since confirm compares it as a string. `formatErrors` caps
  at 50 lines.

## `import-store.ts`

- `loadParticipantContext(db)`, `loadStaffContext(db)`: one read of each roster table, like
  `loadSyncData`. `loadSecretHashes(db)` for the secret check.
- `applyParticipants(db, rows, hashes)` and `applyStaff(db, rows)`: upserts in one transaction.
  Team IDs are looked up inside it, so every row's team must exist by then.
- An alumni keeping their hash gets a plain `update`: SQLite checks the alumni-secret `CHECK` on
  an upsert's insert row before it resolves the conflict.

## Command flow (`import.ts`)

1. Check exactly one source. Defer the reply.
2. Read it with `fetchCsv`: `attachment.size` is checked before the defer, then the response's
   `Content-Length`, then the streamed body. Then `parseCsv`.
3. `propose(user.id, prepare)`. `prepare` loads the context, validates, verifies secrets and
   returns the preview, or `{ error }` holding the error list.
4. `run`: `createTeam` for each new team in order (lazy import of `team-create.ts`), hash secrets,
   apply, then `resyncUsers(guild, userIds)` from `admin-command.ts`.

## Reused

| uses                                                   | from               |
| ------------------------------------------------------ | ------------------ |
| `decisions.propose`, `formatProposal`, `replyInChunks` | #6                 |
| `createTeam`, `parseTeamName`                          | #10                |
| `resyncUsers`, `reply`, `errorText`                    | `admin-command.ts` |
| `plural`                                               | `game-rules.ts`    |

## Order of work

1. `inGameName` and `inGameIdentifier` columns, the unique key, and the migration (`bun run db:generate`).
1. `csv.ts` and its tests.
1. `import-rules.ts` and its tests, one error kind at a time.
1. `import-store.ts` and its self-check.
1. `/import` on top of `/decision`.
1. The in-game name and identifier in `/team list`.
1. Design doc: blank `team_name` is an error, a blank secret keeps the stored hash, the team casing
   and managed-game errors, a secret on a non-alumni row, the size and fetch limits, resync of
   changed rows only, the `in_game_name` and `in_game_identifier` columns, and both in `/team list`.

One commit per step, each passing `check`, `check-types` and `test`.

## Checks

- `bun run test`: quoting, CRLF, BOM, multi-line fields, unclosed quote; each error kind in the
  table; the diff for new, changed and unchanged rows; preview text.
- `SKIP_ENV_VALIDATION=true bun run src/lib/import-store.ts`: upsert twice is idempotent, a blank
  secret keeps the hash, `alumni=false` clears it, rows missing from the file stay.
- By hand against the test guild: a file import and a URL import, an invalid file, confirm with new
  teams, confirm after editing the DB in between (preview changed), and a re-import of the same file
  (nothing added, nothing resynced).

## Ceilings

- `Bun.password.verify` runs once per alumni row with a secret, on propose and again on confirm.
  It takes tens of milliseconds each, which is fine for a few hundred alumni.
- The import checks identifiers ignoring case; the unique key is exact. Two students swapping
  identifiers in one file pass validation but break the key mid-write, so the transaction rolls
  back and nothing is written. Rare; import the swap in two files if it happens.
- Teams are created one at a time to stay inside Discord's rate limits. About 100 new teams fit in
  the 15-minute interaction window; past it, the import still finishes but the reply can't be
  edited, so the `/decision` log is the record.
