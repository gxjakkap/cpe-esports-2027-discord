# Importing rosters

How to prepare the participant and staff CSVs and load them with `/import`. The rules behind it are
in [`feature/11-csv-import/requirement.md`](feature/11-csv-import/requirement.md).

## Before you import

- Create every game (`/game create`) and department (`/department create`) the file names. The file
  refers to them by **slug**, the one given at creation, such as `valorant` or `tech`. An unknown slug
  rejects the file.
- Teams don't need to exist. The import creates any team it doesn't know, with its role and channels.

## Running it

```
/import participants file:<attachment>
/import participants url:https://…
/import staff file:<attachment>
```

- Give exactly one of `file` or `url`.
- `url` must be `https://` and must be readable without signing in. The bot fetches it with no
  credentials, follows redirects and gives up after 15 seconds. A Google Sheet works through
  **File → Share → Publish to web → Comma-separated values (.csv)**.
- The file is at most 1 MiB and must be UTF-8. Excel's "CSV UTF-8" and Google Sheets' CSV export both
  are; Excel's plain "CSV" may not be.

The bot reads the file once and replies with either the list of errors or a preview. Nothing changes
until you run `/decision confirm`. The bot then checks the same rows against the database again and
stops with a new preview if anything moved in between. Run `/decision confirm` again to accept the
new preview.

## File format

- Comma-separated, with a header on the first line. Columns may come in any order, and extra columns
  are ignored, so you can keep notes in the sheet.
- Fields with commas, quotes or line breaks go in double quotes, with `""` for a quote inside. Every
  field is trimmed. Blank lines are skipped.
- Errors give line numbers in the file, counting the header as line 1.

The slugs, IDs and secrets in the examples below are placeholders.

## Participants

One row per **(student, game)**. A student playing two games has two rows.

| column               | required             | what goes in it                                                                                    |
| -------------------- | -------------------- | -------------------------------------------------------------------------------------------------- |
| `student_id`         | yes                  | the KMUTT student ID; the cohort in the nickname comes from its first two digits                   |
| `nickname`           | yes                  | up to 32 characters; the bot builds the Discord nickname from it, so don't add cohort or emojis    |
| `alumni`             | yes                  | `true` or `false`, any case                                                                        |
| `secret`             | when `alumni` = true | the alumni's sign-in secret, which you generate and send them; must be blank when `alumni` = false |
| `game_slug`          | yes                  | the game's slug                                                                                    |
| `team_name`          | yes                  | 1–77 characters; rows with the same name in the same game form one team                            |
| `in_game_name`       | yes                  | up to 64 characters; the player's display name in that game                                        |
| `in_game_identifier` | yes                  | up to 64 characters; the account ID in that game, unique within the game, ignoring case            |

What to put in the in-game columns for each game:

| game                    | `in_game_name`      | `in_game_identifier`                       |
| ----------------------- | ------------------- | ------------------------------------------ |
| Deadlock                | Steam profile name  | SteamID64 (`7656…`)                        |
| League of Legends (LoL) | Riot name (`Kanto`) | Riot ID (`Kanto#1234`)                     |
| RoV                     | in-game name        | UID                                        |
| PUBG PC                 | in-game name        | SteamID64 (`7656…`)                        |
| Valorant                | Riot name (`Kanto`) | Riot ID (`Kanto#1234`)                     |
| Teamfight Tactics (TFT) | Riot name (`Kanto`) | Riot ID (`Kanto#1234`)                     |
| eFootball               | in-game name        | User ID, from the in-game user information |

LoL, Valorant and TFT share one Riot account, so a student in more than one of them usually has the
same Riot ID in each. That's allowed: the identifier only has to be unique within a game.

`nickname`, `alumni` and `secret` belong to the student, so they must match on every row of that
student. The in-game columns and the team belong to the row, so they may differ between games.

```csv
student_id,nickname,alumni,secret,game_slug,team_name,in_game_name,in_game_identifier
67070501001,กันต์,false,,valorant,Night Owls,Kanto,Kanto#1234
67070501001,กันต์,false,,rov,Night Owls,KantoRoV,1234567890
66070501002,มายด์,false,,valorant,Night Owls,Mind,Mind#TH1
60070501003,บอส,true,k3q9-x7mf-22pa,deadlock,Old Guard,bossman,76561198012345678
```

## Staff

One row per **(staff member, department)**. Staff have no alumni path and no secret column.

| column            | required | what goes in it                                                   |
| ----------------- | -------- | ----------------------------------------------------------------- |
| `student_id`      | yes      | the student ID, or any ID for external staff (no cohort is shown) |
| `nickname`        | yes      | up to 32 characters; the same on every row of that staff member   |
| `department_slug` | yes      | the department's slug                                             |

```csv
student_id,nickname,department_slug
65070501010,ปอนด์,tech
65070501010,ปอนด์,activities
64070501011,เจน,graphics
```

## What gets rejected

Any error rejects the whole file and nothing is imported. The reply lists up to 50 errors with their
line numbers. Fix them all and import again. Besides a missing or malformed field, the bot rejects:

- the same (student, game) or (student, department) twice, even when the rows are identical;
- a student whose `nickname`, `alumni` or `secret` differs between rows;
- an `in_game_identifier` already used by another student in that game, in the file or stored;
- a team name that differs from another team of that game only in case (`night owls` and
  `Night Owls`);
- a participant who is staff in a barred department, or a barred-department staff row for someone
  who is a participant;
- a participant who manages the game they're listed for.

## Re-importing

Import the whole roster again whenever it changes. Each row is matched on (student, game) or
(student, department):

- a new row is added;
- a row that differs from what's stored is updated: team, in-game name or identifier, nickname,
  alumni flag or secret;
- anything else is counted as unchanged.

The preview shows these counts, the teams it will create and how many linked members it will resync
(roles and nickname).

- **Nothing is deleted.** A row missing from the file stays as it was. Leaving someone out doesn't
  remove them; `/participant remove` (#15) will.
- **A changed `team_name` moves the player** to that team, creating it if needed. It doesn't rename the
  old team.
- **An alumni's `secret` may be left blank** on re-import; the stored secret is kept. Fill it in only
  to change it.
- If a team fails to create during confirm, the import stops without writing any rows. Teams created
  before the failure are kept, and the next import reuses them.
