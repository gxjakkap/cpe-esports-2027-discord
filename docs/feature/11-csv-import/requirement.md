# Requirement: CSV roster import for participants and staff

Scope: [#11](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/11). Design:
[Data model > Rosters (CSV)](../1-initial-design/init-design.md#rosters-csv) and
[Admin commands > CSV import](../1-initial-design/init-design.md#csv-import).

## `/import participants|staff file? url?`

Two subcommands, hidden from non-administrators. Replies are ephemeral and in English.

| option | rule                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------ |
| `file` | a Discord attachment                                                                             |
| `url`  | `https://` only, fetched with a plain `fetch` (no credentials), redirects followed, 15 s timeout |

- Exactly one of `file` and `url`. Neither, or both, replies with that and changes nothing.
- The source is read once, when the command runs. Confirm re-checks the same rows against the current
  database. It doesn't fetch again, because a presigned URL may have expired by then.
- At most 1 MiB, read as UTF-8. A leading BOM is ignored.
- A failed fetch, a non-2xx status or a file that is too large replies with the reason.

## File format

- Standard CSV: comma-separated, `"` quoting with `""` escapes, quoted fields may hold commas and
  line breaks, CRLF or LF line endings. Blank lines are skipped. Every field is trimmed.
- The first line is the header. Columns may come in any order. A missing or repeated column is an
  error. Extra columns are ignored.
- Line numbers in errors are the file's lines, starting at 1 for the header. A record whose quoted
  field spans lines reports its first line.

| roster       | columns                                                                                        | one row per         |
| ------------ | ---------------------------------------------------------------------------------------------- | ------------------- |
| participants | `student_id, nickname, alumni, secret, game_slug, team_name, in_game_name, in_game_identifier` | (student, game)     |
| staff        | `student_id, nickname, department_slug`                                                        | (staff, department) |

## Validation

The whole file is validated before anything changes. Any error rejects the whole file: the reply
lists every error as `Line {n}: {problem}`, up to 50, then `…and {n} more`.

| check                 | rule                                                                                                                                      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| malformed CSV         | an unclosed quote, or a row with the wrong number of fields                                                                               |
| required fields       | `student_id`, `nickname`, `alumni`, `game_slug`, `team_name`, `in_game_name`, `in_game_identifier`, `department_slug` are non-empty       |
| `nickname`            | 1–32 characters                                                                                                                           |
| `alumni`              | `true` or `false`, any case (sheets export `TRUE`)                                                                                        |
| unknown slug          | `game_slug` names an existing game; `department_slug` an existing department                                                              |
| `team_name`           | 1–77 characters, as [team creation](../10-team-commands/requirement.md#creating-a-team)                                                   |
| `in_game_name`        | 1–64 characters; belongs to that row's game, so it may differ between a student's rows                                                    |
| `in_game_identifier`  | 1–64 characters: the account ID for that row's game, such as a Riot ID (`name#1234`), a SteamID64 or an RoV UID                           |
| duplicate identifier  | the same `in_game_identifier`, ignoring case, for two students in one game: in the file, or against a stored row the file doesn't replace |
| team casing           | a team name that equals another name in the same game (in the file or the database) ignoring case, but not exactly                        |
| duplicate row         | the same (student, game) or (student, department) twice, even if identical                                                                |
| conflicting fields    | `nickname`, `alumni` or `secret` differ between rows of one student                                                                       |
| missing alumni secret | `alumni=true` with a blank `secret`, unless the student is already stored as alumni with a secret                                         |
| secret on non-alumni  | `alumni=false` with a non-blank `secret`                                                                                                  |
| barred overlap        | participants: the student is staff in a barred department. Staff: the row's department is barred and the student is a participant         |
| managed game          | participants: the student manages that game (the rule `/game mgr assign` enforces, #16)                                                   |

A conflict reports each line involved, naming the line it clashes with.

## Preview

A valid file replies with a preview and registers a pending decision through
[`/decision`](../6-decision-confirm/requirement.md). Nothing changes until `/decision confirm`.

- The roster, the source (file name or URL host) and the row and student counts.
- **Added** and **updated** rows. A row is updated when anything stored for it would change: its
  team, in-game name or identifier, or the student's nickname, alumni flag or secret. A secret counts as changed only if it
  doesn't match the stored hash. Unchanged rows are counted too.
- **Teams to create**, grouped by game, with their names.
- **Members to resync**: linked students with an added or updated row.

## Confirm

1. Re-validates the rows against the current database and rebuilds the preview. If it differs,
   nothing runs and the new preview becomes the pending decision (`/decision`).
2. Creates the missing teams, one at a time, through team creation (#10). If one fails, stops and
   replies with the error and the teams created so far. Those stay; no rows are written. Running the
   import again reuses them.
3. Hashes the new secrets with `Bun.password`, then upserts every row in one transaction:
   - participants: the student's nickname, alumni flag and secret hash (kept when the secret is
     blank; cleared when `alumni=false`), and the (student, game) row with its team, in-game name and identifier;
   - staff: the student's nickname and the (student, department) row.
4. Resyncs the members from the preview. Failed Discord calls are listed in the reply; the import
   itself still counts as done.
5. Replies with the counts. `/decision` logs it.

Nothing is deleted: rows and students missing from the file stay as they are.

## `/team list`

Each member line gains the player's in-game name and identifier for that game, after the nickname:
`- {student_id} {nickname} ({in-game name} · {identifier}) {mention or unverified}`. `/lookup` shows it too (#17).

## Out of scope

- Deleting rows missing from the file: `/participant remove` and `/unlink` (#15).
- Renaming teams (design "Open items"). A changed team name creates a new team and moves the player.
- A cap on players per team.
- Linking students: onboarding (#13, #14) and `/link` (#15).
