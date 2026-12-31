# Requirement: `/game mgr assign` and `unassign`

Scope: [#16](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/16). Design:
[Game-manager assignment](../1-initial-design/init-design.md#game-manager-assignment) and
[Admin commands](../1-initial-design/init-design.md#admin-commands). Sync is
[7-member-sync](../7-member-sync/requirement.md).

Both are subcommands of `/game` (group `mgr`), so they're admin-only (`Administrator`), ephemeral and
in English. Replies ping nobody. Both run right away, with no `/decision`: each is undone by the
other.

## `/game mgr assign user game`

| check                                      | reply                                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| unknown game                               | `No game with slug "x".`                                                    |
| `user` isn't linked                        | `<@user> isn't linked.`                                                     |
| their student ID isn't in the staff roster | `<@user> ({id}) isn't in the staff roster.`                                 |
| they play that game                        | `<@user> ({id}) plays {game}, so can't manage it.`                          |
| they already manage that game              | not an error: resyncs and replies as below, with `Already assigned.` on top |

- No department check: any linked staff member can manage a game, though the design expects them to
  come from กิจกรรมและการแข่งขัน.
- On success the bot stores the assignment against the student ID, then syncs the member and replies
  with what the sync changed, its warnings and failed calls, in the `/resync user` format.
- `user` not in the server: the assignment is stored and the reply says they'll be synced when they
  join.
- A failed Discord call keeps the assignment. The admin fixes the cause and runs `/resync user`.
- Logs a `Game manager assigned` embed: admin, member, student ID, game.

## `/game mgr unassign user game`

| check                       | reply                                   |
| --------------------------- | --------------------------------------- |
| unknown game                | `No game with slug "x".`                |
| `user` isn't linked         | `<@user> isn't linked.`                 |
| they don't manage that game | `<@user> ({id}) doesn't manage {game}.` |

- On success the bot deletes the assignment, then syncs and replies as `assign` does. Sync takes off
  the manager role and the emoji. Their other games and roles stay.
- `user` not in the server: the assignment is deleted and the reply says they'll be synced when they
  join.
- Logs a `Game manager unassigned` embed with the same fields.

`{game}` is `{emoji} **{name}**`. The `game` option autocompletes as the other `/game` subcommands
do.

## Edge cases

- A staff member can manage several games; each emoji shows in their nickname, in game creation
  order.
- A manager who is also a participant (of another game) gets the staff nickname with only the
  emojis of the games they manage, and the roles of both rosters (design, "Nicknames").
- `/unlink` and leaving the server keep the assignment. `/game delete` removes it with the game.
- An assignment can't be removed by `user` while its student ID is unlinked: link them again first.

## Out of scope

- A `student_id` option, for unassigning someone who isn't linked.
- Listing a game's managers: `/lookup` shows a member's managed games.
- Importing assignments from CSV.

## Done when

- `bun run check`, `bun run check-types` and `bun run test` pass.
- Unit tests cover every check in both tables.
- The store self-check covers assign, the repeated-assign rejection, unassign, and the cascade
  from `/game delete`.
- By hand in the test guild: assign a staff member (role, nickname emoji, team channel access);
  assign again; assign a participant of that game; assign a non-staff member; unassign; unassign
  again.
