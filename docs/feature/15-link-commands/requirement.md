# Requirement: `/link`, `/unlink`, `/participant remove`

Scope: [#15](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/15). Design:
[Onboarding > Rules](../1-initial-design/init-design.md#rules),
[Admin commands](../1-initial-design/init-design.md#admin-commands) and
[Two-step confirmation](../1-initial-design/init-design.md#two-step-confirmation-decision).
Sync is [7-member-sync](../7-member-sync/requirement.md).

All three are admin-only (`Administrator`), ephemeral and in English. Replies ping nobody.

## `/link user student_id`

Runs right away, with no `/decision`.

| check                                          | reply                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------- |
| `user` is a bot                                | `Bots can't be linked.`                                                   |
| `student_id` (trimmed) is in neither roster    | `{id} isn't in the participant or staff roster.`                          |
| `user` is already linked to `student_id`       | not an error: resyncs and replies as below, with `Already linked.` on top |
| `user` is linked to another student ID         | `<@user> is already linked to {other}. Run /unlink first.`                |
| `student_id` is linked to another Discord user | `{id} is already linked to <@other>. Run /unlink first.`                  |

- The student ID matches the roster exactly, with no format check, because externals have arbitrary
  IDs. An external gets a staff CSV row first, then `/link`.
- On success the bot stores the link, then syncs the member (roles and nickname), and replies with
  what the sync changed, its warnings and failed calls, in the `/resync user` format.
- `user` not in the server: the link is stored and the reply says they'll be synced when they join.
  The rejoin sync (#7) covers it.
- A failed Discord call keeps the link. The admin fixes the cause and runs `/resync user`.
- Logs a `Linked` embed: admin, member, student ID.

## `/unlink user`

Replies with a preview and registers a pending decision.

- Not linked: `<@user> isn't linked.`, and nothing is pending.
- The preview names the member and their student ID, lists the managed roles they hold now, and says
  their nickname will be cleared. If they aren't in the server, it says only the link is deleted.

On confirm (after `/decision` re-checks the preview):

1. Removes every managed role the member holds (the same set as sync) and clears their nickname.
   Each call is attempted even if one fails.
2. Deletes the link, even if a call failed, so a wrong link never blocks a fix. The reply lists the
   failed calls for the admin to fix by hand. `/resync` won't touch an unlinked user.
3. The student ID's roster rows stay: they can be linked again with `/verify` or `/link`.

`/decision` logs the confirm.

## `/participant remove student_id game`

Replies with a preview and registers a pending decision.

| check                               | reply                       |
| ----------------------------------- | --------------------------- |
| unknown game                        | `No game with slug "x".`    |
| `student_id` doesn't play that game | `{id} doesn't play {game}.` |

The preview names the student (ID and nickname), the game, their team if any, and the linked member
if any. If it's their last game, it says the student is removed from the participant roster too.

On confirm:

1. Deletes the `participant_games` row. If it was their last game, deletes the `participants` row
   too (with its alumni secret). The link stays.
2. Resyncs the linked member if they're in the server. Sync strips the game and team roles, and on
   the last game the `Participant` role. Their nickname loses the game's emoji. A member who is also
   staff keeps their staff roles and nickname.
3. Replies with what was removed and any failed calls. `/decision` logs the confirm.

The `game` option autocompletes as `/game` does.

## Out of scope

- `/staff remove`: `/unlink` covers taking staff out (design).
- Moving a link from one account to another: `/unlink`, then `/link`.
- Autocomplete for `student_id`.

## Done when

- `bun run check`, `bun run check-types` and `bun run test` pass.
- Unit tests cover the `/link` checks and the `/unlink` and `/participant remove` preview text.
- Store self-checks cover link insert and delete, and removing a middle and a last game.
- By hand in the test guild: link a roster member and an unknown ID; link a taken ID; unlink with
  confirm and cancel; remove a player's second game, then their last.
