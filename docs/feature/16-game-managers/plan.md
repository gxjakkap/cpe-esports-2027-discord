# Plan: `/game mgr assign` and `unassign`

No schema change. `game_managers` (#4) has the `(studentId, gameId)` primary key and cascades from
`staff` and `games`. Sync (#7) already reads it for the manager role and the nickname emojis, and
`/game delete` (#8) already counts and removes its rows.

## Files

No new files: the command is a subcommand group of `/game`, so each part goes next to the game code.

| file                                | adds                                                                 |
| ----------------------------------- | -------------------------------------------------------------------- |
| `src/lib/game-rules.ts`             | pure: `checkAssign`, `checkUnassign`                                 |
| `src/__test__/game-rules.test.ts`   | vitest for the above                                                 |
| `src/lib/game-store.ts`             | `getManagerFacts`, `assignManager`, `unassignManager`; self-check    |
| `src/interactions/commands/game.ts` | the `mgr` group, its two handlers, group-aware dispatch, description |

## `game-store.ts`

- `getManagerFacts(db, studentId, gameId)`: `{ isStaff, plays, manages }`: a `staff` row, a
  `participant_games` row and a `game_managers` row for the pair.
- `assignManager(db, studentId, gameId)`: inserts the row. Throws on a repeat (primary key).
- `unassignManager(db, studentId, gameId)`: deletes the row.

The link comes from `getLinkByUser` in `link-store.ts`, loaded lazily as `/link` does.

## `checkAssign` and `checkUnassign`

In `game-rules.ts`, next to `gameLabel` (the `{emoji} **{name}**` label). Each takes the user ID,
the label and a `ManagerTarget` (the linked student ID plus the facts), or null when the user isn't
linked. They return `{ error }`, in the order of the tables in requirement.md, or the student ID to
write, plus `same` (already assigned) for assign. Shaped like `checkLink` in `link-rules.ts`.

## `game.ts`

- Builder: `.addSubcommandGroup` named `mgr` with `assign` and `unassign`, each with a required
  `user` option and the shared `gameOption`. The top-level description becomes
  `(Admin) Create, edit and delete games, and assign their managers.`
- Dispatch: the handler key is `mgr assign` or `mgr unassign` when
  `options.getSubcommandGroup()` is set, else the subcommand as now. Autocomplete needs no change:
  the focused option is still `game`.
- Both handlers defer first (sync can pass the 3-second window), then `findGame`, the link, the
  facts and the check, with no await between the check and the write.
- One local helper syncs the member and returns the reply lines: `options.getMember("user")`, then
  `syncMember` and `formatSyncResult` from `resync.ts`, or the "synced when they join" line when
  they're not in the server. This is what `/link` does.
- Logs through `logAction` with an embed shaped like `/link`'s, plus a `Game` field.

## Order of work

1. `checkAssign`, `checkUnassign` and their tests.
1. The store functions and their self-check.
1. `/game mgr assign` and `unassign`.

One commit per step, each passing `check`, `check-types` and `test`. The design-doc update goes in
with these docs.

## Checks

- `bun run test`: every row of both check tables, including the repeated assign.
- `SKIP_ENV_VALIDATION=true bun run src/lib/game-store.ts`: facts before and after assign; a repeat
  insert is rejected; unassign removes only that game's row; `deleteGame` removes the assignment.
- By hand: the list in requirement.md, "Done when".
