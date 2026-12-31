# Plan: `/link`, `/unlink`, `/participant remove`

No schema change. `links` already has both columns unique and no FK (#4), and
`participant_games` cascades from `participants`.

## Files

| file                                       | holds                                                           |
| ------------------------------------------ | --------------------------------------------------------------- |
| `src/lib/link-rules.ts`                    | pure: `checkLink`, `formatUnlinkPreview`, `formatRemovePreview` |
| `src/__test__/link-rules.test.ts`          | vitest for the above                                            |
| `src/lib/link-store.ts`                    | Drizzle queries below; `import.meta.main` self-check            |
| `src/interactions/commands/link.ts`        | `/link`                                                         |
| `src/interactions/commands/unlink.ts`      | `/unlink`, on `/decision`                                       |
| `src/interactions/commands/participant.ts` | `/participant remove`, on `/decision`; `game` autocomplete      |

## `link-store.ts`

- `getLinkByUser(db, userId)`, `getLinkByStudent(db, studentId)`.
- `isInRoster(db, studentId)`: a `participants` or `staff` row exists.
- `insertLink(db, studentId, userId)`, `deleteLink(db, userId)`.
- `getPlayerRow(db, studentId, gameId)`: the row, nickname, team name and role, the link, and how
  many games the student plays.
- `removePlayer(db, studentId, gameId)`: deletes the row, and the `participants` row when no game is
  left, in one transaction.

## `checkLink`

Takes the bot flag, the trimmed ID, the roster check and both existing links. Returns an error
string, `"same"` (already linked to this pair) or `"ok"`, in the order of the table in
requirement.md.

## Discord calls

- `/link`: `syncMember` from `member-state.ts`, then `formatSyncResult` imported from `resync.ts`
  as is (tests already import it from there).
- `/unlink`: the managed set from `loadSyncData(db).managed`, filtered by the roles the member holds.
  The member is fetched by REST; Unknown Member means not in the server. Steps through
  `runBestEffort`: `member.roles.remove(ids)` and, when they have one, `member.setNickname(null)`,
  each a `removal` so Unknown Member counts as done. `planSync` isn't reused: its `nickname: null` means
  "leave it", not "clear it".
- `/participant remove`: `resyncUsers(guild, [userId])` from `admin-command.ts`.
- `/link` logs through `logAction` with an embed shaped like `game.ts`'s `logEmbed`. The other two
  are logged by `/decision`.

## Choices

- `/unlink` deletes the link even if a Discord call failed. Unlike `/team delete`, a re-run can't
  pick up, because a broken link would block relinking the right account.
- `/participant remove` deletes the student on their last game, so the `Participant` role comes off
  (decided on #15).
- `/link` rejects IDs in no roster and never moves a link (decided on #15).

## Order of work

1. `link-rules.ts` and its tests.
1. `link-store.ts` and its self-check.
1. `/link`.
1. `/unlink`.
1. `/participant remove`.
1. Design doc: the reject rules for `/link`, deleting the student on their last game, `/unlink`
   deleting the link even after a failed call.

One commit per step, each passing `check`, `check-types` and `test`.

## Checks

- `bun run test`: every `checkLink` branch; both previews (in and out of the server, with and
  without a team, last game or not).
- `SKIP_ENV_VALIDATION=true bun run src/lib/link-store.ts`: insert, the unique rejections, delete;
  remove a middle game keeps the student, remove the last deletes them and keeps the link.
- By hand: the list in requirement.md, "Done when".
