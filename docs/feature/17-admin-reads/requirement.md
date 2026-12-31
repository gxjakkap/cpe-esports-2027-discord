# Requirement: Admin reads: `/lookup` and `/unverified`

Scope: [#17](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/17). Design:
[Admin commands](../1-initial-design/init-design.md#admin-commands).

Two top-level commands, hidden from non-administrators. Replies are in English and ephemeral unless
`public` is true. They ping nobody, and long replies are split under 2000 characters. Neither
command writes to the database or the action log.

## `/lookup user? student_id? public?`

Exactly one of `user` and `student_id`. Neither or both replies
`Give exactly one of user or student_id.`

| given        | finds                                                                        |
| ------------ | ---------------------------------------------------------------------------- |
| `user`       | the student ID linked to that account, then that student's record            |
| `student_id` | trimmed; that student's record, and the account linked to it if there is one |

The reply holds:

- **Student ID**, and the **link**: the linked mention, then `in server` or `left the server`
  (one member fetch), or `not linked`.
- **Alumni attempts**: `{n} failed`, plus `locked` at 5 or more. Attempts are kept per Discord
  account, so this shows only when there's an account: the given `user`, or the linked one.
  Left out when there are none.
- **Participant**, if on that roster: nickname, alumni yes or no, then one line per game in
  creation order: emoji, game name, team (or `no team`), in-game name and identifier. The secret
  hash is never shown.
- **Staff**, if on that roster: nickname, departments (each marked `barred` if it is), and the
  games they manage.
- A line `Not on the participant roster` or `Not on the staff roster` for a missing one.

Not found:

| case                                                | reply                                                                |
| --------------------------------------------------- | -------------------------------------------------------------------- |
| `user` with no link                                 | `<@user> isn't linked to a student ID.`, plus alumni attempts if any |
| `student_id` on neither roster and not linked       | `No record for student ID {id}.`                                     |
| `student_id` on neither roster but linked (`/link`) | the student ID and link, and `Not on either roster`                  |

## `/unverified game? public?`

Roster entries with no linked Discord account.

- **With `game`**: that game's unlinked players, sorted by student ID: student ID, nickname, team
  (or `no team`). Header: `{game}: {n} of {players} unverified`.
- **Without `game`**: one section per game in creation order, as above, then one section per
  department for unlinked staff (`Staff: {department}`), then `Staff: No department` for staff
  with none. A student on both
  rosters or in two games appears in each section. Header: `{n} unverified students`, counting
  each student once.
- Sections with nobody unverified are left out. If nobody is, the reply says
  `Everyone on the roster is verified.`, or `Everyone in {game} is verified.` with `game`.
- An unknown game replies `No game with slug "x".`

## Autocomplete

`game`: as `/game` and `/team`: name or slug, up to 25, in creation order.

## Out of scope

- Writing anything: unlocking alumni is `/alumni unlock` (#14), linking is `/link` (#15).
- Listing linked members who left the server. `/lookup` shows it per student only.
- Filtering `/unverified` by department.
