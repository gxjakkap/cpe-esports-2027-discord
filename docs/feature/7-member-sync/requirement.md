# Requirement: member sync

Scope: [#7](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/7). Design:
[Nicknames](../1-initial-design/init-design.md#nicknames) and
[Onboarding > Rules](../1-initial-design/init-design.md#rules).

## Sync

One operation takes a guild member and makes their roles and nickname match the database. It does
nothing for a Discord user with no row in `links`.

A linked student ID is a **participant** when it has a `participants` row and **staff** when it has
a `staff` row. It can be both (only when none of its departments is barred).

### Roles

**Managed roles** are every role the database knows about, whether the bot created it or an admin
linked an existing one:

- `participantRole` and `staffRole` from `/setup`
- each game's role and manager role
- each team's role
- each department's role

**Wanted roles** for one member:

| when                                   | roles                   |
| -------------------------------------- | ----------------------- |
| participant                            | `participantRole`       |
| each of their games                    | the game's role         |
| each of their games with a team        | the team's role         |
| staff                                  | `staffRole`             |
| each of their departments              | the department's role   |
| each game they manage (`gameManagers`) | the game's manager role |

Sync adds the wanted roles the member lacks and removes the managed roles they hold but aren't
wanted. Roles the database doesn't know about are never touched.

- A linked member in neither roster (an external linked with `/link` whose rows were removed) loses
  every managed role.
- An unset `participantRole` or `staffRole` is skipped, and the result warns with
  `missingSettingMessage`.
- A role id that no longer exists in the guild is skipped, and the result warns about it.

### Nickname

| member           | format                                              |
| ---------------- | --------------------------------------------------- |
| participant only | `{nickname} {cohort} {game emojis}`                 |
| staff (or both)  | `[Staff] {nickname} {cohort} {managed-game emojis}` |
| neither roster   | left as it is                                       |

- `{nickname}` comes from the `staff` row when the member is staff, otherwise from the
  `participants` row. Surrounding whitespace is trimmed.
- **Cohort**: the first two digits of the student ID minus 29 (`67…` → `38`). Left out when the ID
  isn't all digits, or when the result is below 1.
- **Emojis**: one per game, in game creation order (`games.id`), with no space between them.
- Empty parts are left out, and the rest are joined by single spaces.
- **Length**: at most 32, counted in UTF-16 units (JavaScript `length`). This over-counts emojis if
  Discord counts code points, so a nickname is never rejected for length. When it's too long:
  1. Trim `{nickname}` from the end, whole graphemes at a time, so a Thai vowel or tone mark is
     never split from its letter. Trailing spaces go too.
  2. If the nickname part is gone and it's still too long, drop it and then drop emojis from the
     end until it fits.

### Failures

Every Discord call is attempted even if an earlier one fails. A call that fails (the member is the
server owner, a role sits above the bot's highest role, missing Manage Roles or Manage Nicknames) is
reported in the result instead of stopping the sync. Nothing is written to the database.

## Rejoin

When a member joins the guild and their user id is in `links`, the bot syncs them. Failures go to
the console only. Unlinked members are left alone; the verify prompt covers them.

## `/resync user?`

Admin only (`setDefaultMemberPermissions(Administrator)`), ephemeral, English. It replaces the
reference bot's `/repairparticipantnickname` and `/repairstaffnickname`.

- **With `user`**: syncs that member. Not linked: "<@user> isn't linked." Replies with what changed
  (roles added, roles removed, nickname) or "Already correct.", plus any warnings and failures.
- **Without `user`**: syncs every linked member in the guild and replies with a report, split over
  several messages when it passes 2000 characters:
  - Updated: count
  - Already correct: count
  - Not in server: the linked users who aren't members
  - Warnings: each distinct warning once
  - Failed: one line per failed call, naming the member
- Replies send no mentions.

## Not in this ticket

- Calling sync from verify, link, import, game edit and the other flows. Each ticket adds its call.
- Logging sync or `/resync` to `logChannel`: the design doesn't list it as a logged action.

## Done when

- `bun run check`, `bun run check-types` and `bun run test` pass.
- Unit tests cover the nickname builder (cohort, non-numeric IDs, emoji ordering, trimming with Thai
  text, the staff format) and the role diff (adds, removes, leaves unmanaged roles alone).
- By hand in a test guild, with rows seeded in the database: `/resync` fixes a member whose roles
  and nickname were changed by hand; leaving and rejoining restores them; the report lists a member
  the bot can't edit as failed.
