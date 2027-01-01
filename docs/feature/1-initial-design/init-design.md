# 1. Initial design

Discord bot for the CPE Esports 2027 participant server. It onboards participants and on-duty staff by
student ID, gives them roles and nicknames, and manages games, teams and departments. This file
records every decision from the initial design session.

## Source requirements

- Participants and staff get separate roles. Staff get the Staff role plus their own department role.
  The organiser grants admin by hand.
- One participant can compete in several games.
- The bot sets participant nicknames automatically.
- Admins create **games** (name, slug, emoji), each linked to a role in the participant server.
- Participant and staff rosters are imported from CSV, either as an uploaded attachment or from an
  object-storage link.
- Participants and staff onboard by student ID, with a separate command for staff.

## Scope

- The bot works in **one guild only: the participant server**. It never joins or reads the staff
  server. That server's roles are handled by a separate reaction-role bot.
- "Staff onboarding" means on-duty staff (competition managers, livestream and technical crew) joining
  the participant server. The staff CSV only lists staff who need to be there.
- Teams are in scope: each team gets a role, a private text channel and a private voice channel.

## Repository and tooling

- A single package (no monorepo), with the structure of `bmhk-2026/apps/discord` flattened to the repo
  root.
- Stack: Bun, vite-plus (`vp`), vitest, commitlint, oxlint, oxfmt. Ultracite is dropped.
- Env is loaded with t3-env and zod in one `src/env.ts`, replacing the `@bmhk-2026/env` workspace
  package.
- Storage is SQLite through Drizzle ORM (`drizzle-orm/bun-sqlite`). `drizzle-kit generate` produces SQL
  migrations, which are committed and applied at startup by the bun-sqlite migrator.
  `drizzle-kit push` is not used against the deployed database.
- The settings key/value store becomes a Drizzle table.
- Deploy: a Dockerfile simplified to one package, with a volume holding the SQLite file. Every push
  to `main` that passes CI builds the image, pushes it to GHCR as `:latest` and redeploys staging. A
  manual release retags that image as `:production`, without rebuilding, and redeploys production.
  Both run on Coolify from one `compose.yaml`, which differs only in env (`IMAGE_TAG`, `APP_ENV`).
  A cloudflared sidecar in compose exposes the OAuth callback, so no inbound ports are opened.
  `deploy-if-changed` stays, so slash commands are redeployed on start only when they've changed.
  See `docs/feature/18-docker-deploy/`.

### Kept from the reference bot

- The loader and manifest pipeline (`scripts/gen-*-manifest.ts`, `src/loaders/*`), `src/types.ts`,
  `deploy-cmd.ts` and `deploy-if-changed.ts`.
- These lib helpers: `best-effort`, `chunk-lines`, `gateway-retry`, `format-help`, `honeypot`,
  `moderate-verify-channel`, adapted as needed. `member-cleanup` was dropped: `/unlink` strips
  the managed roles itself (#15).
- These commands: `/ping`, `/version`, `/help`, `/send-message`, `/settings` (reshaped), `/setup`
  (rewritten), the verify prompt (text only), nickname repair and `/unlink`. `/sethoneypot` and
  `/removehoneypot` were carried over, then replaced by `/settings` in #5. Nickname repair is
  rebuilt as `/resync` in #7.

### Removed

- Everything that depends on the API server: `internal-api` (Elysia), `server-fetch`, `services/*`,
  team-info pager, `/codeinfo`, `/teaminfo`, `/lookupparticipant` (rewritten as `/lookup`),
  create/cleanup teams channel, `/listabsentteams`, `/repairpermission`, the verify-code modal and the
  confirm button.
- `/verifydeadline`.
- The staff-guild split: `guildScope`, `partition-commands`, the `GLOBAL` flag, and the
  `DISCORD_STAFF_GUILD_ID` and `DISCORD_MAIN_GUILD_INVITE_URL` env vars.

## Command registration and permissions

- Every command is deployed guild-scoped to the participant guild.
- Admin commands use `setDefaultMemberPermissions(Administrator)`, so members without that
  permission never see them. There is no bot-managed admin role.
- Admin command output is ephemeral by default. Read commands take an optional `public` flag to post
  visibly.

## Language

- Member-facing text (onboarding prompts, errors, the OAuth result page) is in Thai.
- Admin command output is in English.

## Data model

### Game

- `name`, `slug` (unique and immutable), `emoji` (unicode only, because nicknames can't contain custom
  emoji; this is checked on create; unique, so each emoji in a nickname names one game), and a creation order.
- **Role**: optional on `/game create`. If it's left out, the bot creates a role named after the game.
  The bot stores whether it owns the role.
- The bot always creates:
  - A category named `{emoji} {name}`. A category holds at most 50 channels, so when one is full the
    bot creates an overflow category `{emoji} {name} (2)`, then `(3)`, and so on.
  - A game-manager role named `[{slug}] Manager`.

### Department

- `name`, `slug`, a `barred` flag, and an optional role. If no role is given, the bot creates one, and
  records ownership the same way as for games.
- The known departments are ประธาน, ทะเบียน, เทคนิค, กิจกรรมและการแข่งขัน, ประสานงาน, กราฟิก,
  ประชาสัมพันธ์, บัญชี and โสต.
- `barred` marks departments whose staff may not compete. At least เทคนิค and กิจกรรมและการแข่งขัน are
  barred. Admins can toggle the flag, because the policy is still under discussion.
- Game managers come from กิจกรรมและการแข่งขัน. Every member of that department is expected to manage at
  least one game. The bot doesn't enforce either (#16).

### Team

- Identified by (game, team name).
- **Role**: `[{slug}] {team}`.
- **Channels**: a text channel named with the team's slug and a voice channel named with the team's
  name, both under the game's category. The slug is the name lowercased, with whitespace turned into
  `-`; it isn't stored. Both channels go in the same category, so a category with 49 or 50 channels
  counts as full and the next overflow category is used or created.
- **Visibility**: `@everyone` is denied. The team role and that game's manager role are allowed, and
  the bot keeps its own overwrite to manage the channels. The generic Staff role gets **no** access,
  so a staff member who also competes can't see opponents' channels.
- Teams are created during import when a CSV row names a team that doesn't exist yet. There is no
  `/team create`. Details: [10-team-commands/requirement.md](../10-team-commands/requirement.md).

### Base roles

- `/setup` stores a `Participant` and a `Staff` role. Each can be given as an option to link an
  existing role. If it isn't given, the stored role is kept while it still exists, and otherwise
  the bot creates one.
  - Every verified participant gets `Participant`.
  - Every verified staff member gets `Staff`, plus their department roles and any game-manager roles.

### Rosters (CSV)

**Participants**: one row per (student, game).

| column               | notes                                                                                                                                                                                              |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `student_id`         |                                                                                                                                                                                                    |
| `nickname`           | must be the same on every row for that student                                                                                                                                                     |
| `alumni`             | `true` or `false`; must be the same on every row for that student                                                                                                                                  |
| `secret`             | pre-generated alumni secret; required when `alumni=true`, hashed at rest with `Bun.password`. Blank keeps the stored hash of a student already stored as alumni; must be blank when `alumni=false` |
| `game_slug`          | must match an existing game                                                                                                                                                                        |
| `team_name`          | required; a name that differs from another team of the game only in case is rejected                                                                                                               |
| `in_game_name`       | required; the player's name in that game                                                                                                                                                           |
| `in_game_identifier` | required; the account ID in that game (Riot ID `name#1234`, SteamID64, RoV UID), unique within the game, ignoring case                                                                             |

**Staff**: one row per (staff member, department). Columns: `student_id`, `nickname`,
`department_slug`. There is no alumni path for staff.

- **One link per ID**: each student ID links to at most one Discord account, and each Discord account
  to at most one record.
- **Overlap rule**: a student ID may appear in both rosters unless one of its staff departments is
  barred. Barred overlaps are rejected on import, in both directions. Toggling `barred` doesn't remove
  anyone after the fact; the bot only reports the conflicts.

### Game-manager assignment

- Stored against the staff member's student ID, so it survives a rejoin and `/unlink`.
- The assignee must be linked (onboarded) staff and must not be a participant in that game. Their
  department isn't checked: any staff member can manage a game (decided on #16).
- `/game mgr assign` and `unassign` run right away, with no `/decision`, because each undoes the
  other. Details: [16-game-managers/requirement.md](../16-game-managers/requirement.md).

## Nicknames

- **Participant**: `{nickname} {cohort} {game emojis}`, for example `กันต์ 38 🔫🍗`.
- **Staff**: `[Staff] {nickname} {cohort} {emojis of managed games}`.
- A member in **both rosters** gets the staff format, with the staff nickname and only the emojis of
  the games they manage. They still get the roles of both rosters.
- **Cohort**: the first two digits of the student ID minus 29, for everyone (`67…` → `38`). It's left
  out if the ID isn't numeric, which happens for external staff added with arbitrary IDs.
- Emojis are ordered by game creation.
- Discord caps nicknames at 32 characters. If the result is longer, the bot trims the `{nickname}` part
  and keeps the cohort and emojis.
- The format is built in code from the CSV fields, so no full nickname column is needed.

## Member sync

- One sync operation makes a linked member's roles and nickname match the database. Every flow that
  changes a member calls it, and so do rejoins and `/resync`.
- It adds missing roles and removes stale ones among the **managed roles**: every role the database
  knows about (`Participant`, `Staff`, game, manager, team and department roles), whether the bot
  created it or an admin linked it. Other roles are never touched.
- Details: [7-member-sync/requirement.md](../7-member-sync/requirement.md).

## Onboarding

### Prompt

- `/verifyprompt` posts a **text-only** Thai embed, with no buttons, in the verify channel. It tells
  members to run `/verify` or `/verifystaff`, and points to `supportChannel` when it is set. This
  matches the bmhk-2026 prompt.
- When the `verifyChannel` setting is set, non-admin messages in that channel are auto-deleted.

### `/verify` (participants)

`/verify` replies ephemerally with two buttons.

1. **Current student** is a link button to the bot's `/oauth/start`, which redirects to Microsoft
   sign-in. Discord link buttons allow 512 characters, too few for the full authorize URL.
   - The flow is OAuth 2.0 authorization code with PKCE, against an app registered **inside the KMUTT
     tenant** (single-tenant).
   - The `state` parameter is HMAC-signed and holds the Discord user ID, the roster kind and an expiry
     10 minutes out.
   - The PKCE verifier is held in memory, keyed by state. A bot restart simply means the user tries
     again.
   - A `Bun.serve` callback exchanges the code, checks that the token's `tid` is KMUTT's, and fetches
     the user with `getMe` from `kmutt-msft-graphapi-mapping` (`User.Read` scope). Its `id`
     (`onPremisesSamAccountName`) is the student ID; a real sign-in confirmed `User.Read` can read it
     (#12). The whole mapped user goes to the verify flow.
   - The browser shows a Thai result page with the verify outcome (linked, not in the roster, already
     linked, and so on).
2. **Alumni** opens a modal for student ID and secret:
   - The secret is checked against the hash stored from the CSV.
   - After 5 failed attempts the Discord user is locked out, until an admin runs
     `/alumni unlock user`.
   - Only rows with `alumni=true` can use this path. The final secret format is still open; the code
     assumes a pre-generated secret arrives in the CSV.

When the student ID matches the participant roster, the bot links the user, applies the
`Participant`, game and team roles, and sets the nickname.

### `/verifystaff` (staff)

- Uses the same Entra sign-in, matched against the staff roster.
- On success the bot applies `Staff`, the department roles and any game-manager roles, and sets the
  nickname.
- There is no alumni path. Alumni and external staff are onboarded with `/link`.

### Rules

- **Not in the server**: a member who left before finishing sign-in isn't linked.
- **Not in the roster**: the bot rejects the attempt with a Thai message that points to the support
  channel. If the ID is in the other roster, the message names the other command.
- **Already linked** to another Discord account, or the account to another ID: the bot rejects the
  attempt. An admin has to run `/unlink` first. Links are never moved automatically.
- **Verifying again** with the same account and ID is a success that reruns member sync. A member in
  both rosters needs only one of the two commands.
- Details: [13-verify-onboarding/requirement.md](../13-verify-onboarding/requirement.md).
- **Admin override**: `/link user student_id` links someone by hand and applies the same roles and
  nickname. Use it for externals, for broken accounts, and for alumni until their own path is
  settled. It follows the same rules: the student ID must be in a roster (an external gets a staff
  CSV row first), and a taken ID or account is rejected. Details:
  [15-link-commands/requirement.md](../15-link-commands/requirement.md).
- **Unlinking**: `/unlink` strips every managed role, clears the nickname and deletes the link. The
  link is deleted even if a Discord call fails, so a wrong link never blocks a fix; the failed calls
  are reported for the admin to fix by hand. Roster rows stay.
- **Rejoining**: when a linked member rejoins (`guildMemberAdd`), the bot reapplies their roles and
  nickname. Leaving the server doesn't unlink them.

## Admin commands

All admin commands run in the participant server and require Administrator.

| command                                                                                  | notes                                                                                                                    |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `/game create name slug emoji role?`                                                     | creates the category and manager role, plus the game role if none is given                                               |
| `/game edit game name? emoji?`                                                           | renames the bot-owned roles and the category, and resyncs the affected nicknames; the slug can't change                  |
| `/game delete game`                                                                      | cascades: teams, their channels and roles, participant rows, manager assignments, the category, and bot-owned roles      |
| `/game mgr assign user game` / `unassign`                                                | the user must be linked staff who doesn't play that game; resyncs them                                                   |
| `/department create name slug barred role?` / `edit department name? barred?` / `delete` | `edit` lists the participant overlaps that turning `barred` on creates; `delete` cascades the same way as `/game delete` |
| `/team delete game team`                                                                 | removes the role and both channels, and clears the team from its members' rows                                           |
| `/team list game public?`                                                                | teams, members with their in-game name and identifier, and verification status                                           |
| `/participant remove student_id game`                                                    | removes the game row and strips the game and team roles; on the student's last game, removes the student too             |
| `/import participants\|staff file? url?`                                                 | exactly one of the two                                                                                                   |
| `/link user student_id` / `/unlink user`                                                 |                                                                                                                          |
| `/alumni unlock user`                                                                    |                                                                                                                          |
| `/lookup user? student_id? public?`                                                      | exactly one of `user` and `student_id`; roster record, link, games and teams, departments, managed games                 |
| `/unverified game? public?`                                                              | roster entries with no linked Discord account: that game's, or both rosters without `game`                               |
| `/setup participant? staff?`                                                             | links the given roles, keeps stored ones that still exist, creates the rest                                              |
| `/settings set-channel key channel` / `get` / `list` / `clear`                           | keys are a fixed choice list: `logChannel`, `honeypotChannel`, `verifyChannel`, `supportChannel`                         |
| `/verifyprompt`                                                                          | posts the onboarding prompt in `verifyChannel`                                                                           |
| `/resync user?`                                                                          | syncs roles and nicknames of one linked member, or of all of them; replaces the two nickname repair commands             |
| `/send-message`, `/help`, `/version`, `/ping`                                            | carried over                                                                                                             |
| `/decision confirm` / `cancel`                                                           | see below                                                                                                                |

There is no `/staff remove`. `/unlink` covers taking a staff member out.

### Two-step confirmation (`/decision`)

- These commands reply first with a full preview of everything they'll affect, then wait for
  `/decision confirm` or `/decision cancel`:
  - `/game delete` and `/department delete`
  - `/team delete`
  - `/participant remove`
  - `/unlink`
  - CSV import (preview: added, updated, teams to create, members to resync)
- Each admin has at most one pending decision. A new destructive command replaces it.
- A pending decision expires after 10 minutes and is held in memory, so a restart cancels it.
- `confirm` re-checks everything before running: it rebuilds the preview from the current state. If
  the preview differs, nothing runs and the new preview becomes the pending decision.
- Confirms, failed confirms and cancels are logged.
- Cascades delete only the roles the bot created. Linked roles are removed from members and left in
  place, and the preview says which roles will be deleted and which unlinked.

### CSV import

- **Sources**: a Discord attachment, or an HTTPS URL (presigned or public) fetched with a plain
  `fetch`. The bot stores no S3 credentials. At most 1 MiB of UTF-8; a URL fetch times out after
  15 seconds and must stay on HTTPS through redirects. The file is read once; confirm re-checks those
  rows against the current database.
- **All or nothing**: the whole file is validated first. If anything is wrong, nothing is imported and
  the bot replies with errors by line number. Errors include an unknown game or department slug,
  conflicting per-student fields, a missing alumni secret, a barred overlap, a participant who
  manages that game, and a repeated in-game identifier. Full list:
  [11-csv-import/requirement.md](../11-csv-import/requirement.md#validation).
- **Upsert**: rows are matched by student ID (plus game or department) and updated, and new rows are
  added. Nothing is deleted; removals go through the explicit commands.
- After an import is confirmed, the bot creates any missing teams and resyncs the roles and nickname of
  every linked member with an added or updated row.

## Logging

- Important actions are logged as short embeds to `logChannel`, a channel in the participant server:
  imports, verifications (including rejected ones), links and unlinks, decisions, honeypot bans and failed alumni attempts. The
  honeypot uses this channel too; there is no separate honeypot log channel.
- An unset or broken `logChannel` never blocks the action; the bot only warns on the console.
- The honeypot can't share a channel with any other channel setting.

## Environment

`DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` (the participant server),
`DISCORD_DB_PATH`, `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `PUBLIC_BASE_URL`,
`OAUTH_STATE_SECRET`, `HTTP_PORT`, plus `APP_ENV` (`staging` or `production`) and the build-info
variables (`COMMIT_SHA` and the rest) used by `/version`.

## Open items

- The alumni secret format and how secrets reach alumni. The code assumes a pre-generated value in
  the CSV.
- Whether staff from departments that aren't barred may compete. For now the `barred` flag handles
  it.
- Editing team names. Not supported yet; delete the team and import it again.
