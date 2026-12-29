# Plan: Games: `/game create`, `edit`, `delete`

## Files

| file                                | holds                                                                                                                       |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/game-rules.ts`             | pure: `parseName`, `parseSlug`, `parseEmoji`, `linkedRoleProblem`, `categoryName`, `managerRoleName`, `formatDeletePreview` |
| `src/__test__/game-rules.test.ts`   | vitest for the above                                                                                                        |
| `src/lib/game-store.ts`             | Drizzle queries on `games` and `game_categories`; `import.meta.main` self-check                                             |
| `src/interactions/commands/game.ts` | the `/game` builder, subcommand dispatch, the Discord calls, autocomplete                                                   |

One schema change: `games.emoji` becomes unique (migration `game-emoji-unique`), so the database
rejects a second game with the same emoji, as it does for slugs.

## `game-store.ts`

Every function takes the `Db` first.

- `createGame(db, game, categoryId)`: inserts the game and its position-1 category in one transaction.
- `getGameBySlug`, `getGameByEmoji`, and `searchGames(db, text)` (`instr` on lowercased name and
  slug, so no `like` escaping; ordered by `id`, limit 25).
- `updateGame(db, id, { name?, emoji? })` and `deleteGame(db, id)` (the cascades from #4 do the rest).
- `getCategories(db, gameId)`, ordered by position.
- `getSyncUserIds(db, gameId)`: Discord user IDs (through `links`) of linked players and managers.
- `getFootprint(db, game)`: the DB part of the delete preview (teams, categories, row counts, sync
  IDs). The command adds the Discord-only parts: members holding a linked role, and stray channels.
- `isRoleInUse(db, roleId)`: any game, manager, team or department role, or the `participantRole` and
  `staffRole` settings.

The command file loads this module with `await import(...)`, as `setup.ts` does.

## Discord calls

- Create: `guild.roles.create({ name })`, then `guild.channels.create({ type: GuildCategory,
permissionOverwrites: [@everyone deny ViewChannel, bot allow ViewChannel + ManageChannels +
ManageRoles] })`. Created IDs go into a local list. On error, delete them in reverse and rethrow.
- Edit: `role.setName` and `category.setName` from the guild cache, only where the name differs,
  as `runBestEffort` steps. The DB row is updated after them either way, so running the same edit
  again renames whatever failed.
- Resync (edit and delete): `guild.members.fetch()` for every member, as `/resync` does, because a
  fetch by ID is capped at 100 IDs per gateway request; then `syncMember` for each affected one.
- Delete: each removal is a `runBestEffort` step (`src/lib/best-effort.ts`). Error codes `10011`
  (Unknown Role) and `10003` (Unknown Channel) count as success. A linked role is removed per member
  with `member.roles.remove`, after `guild.members.fetch()` (wrapped in `retryOnGatewayRateLimit`)
  so the member list is complete.
- Role hierarchy check: `role.editable`, as `/setup` does.
- Discord allows two renames per channel every 10 minutes, so a second edit soon after the first
  waits for the limit (discord.js queues it). `/game edit` defers its reply.

## Dependencies

| uses                                                                    | from | used by                      |
| ----------------------------------------------------------------------- | ---- | ---------------------------- |
| `decisions.propose(userId, prepare)`, `formatProposal`, `replyInChunks` | #6   | `/game delete`               |
| `loadSyncData(db)`, `syncMember(member, data)` (`member-state.ts`)      | #7   | edit (emoji), delete confirm |
| `logAction(guild, embed)`                                               | #5   | create, edit                 |
| `participantRole`, `staffRole` settings                                 | #5   | `isRoleInUse`                |

- `/game delete`'s `prepare` reads the game and its footprint and returns `{ summary, preview, run }`,
  or `{ error }` if the game is gone. `/decision confirm` calls it again and runs only if the preview
  is unchanged, so the re-check is the same code as the preview.
- `/decision` already logs the confirmed result, so `/game delete` doesn't log on its own.
- Sync only strips roles the DB still knows about. Once the game row is gone, its linked role is
  unknown to sync, which is why confirm strips it from members before deleting the row.

## Order of work

1. The `games.emoji` unique migration, with a duplicate-emoji case added to the `db.ts` self-check.
1. `game-rules.ts` and its tests.
1. `game-store.ts` and its self-check.
1. `/game create` and autocomplete.
1. `/game edit`.
1. `/game delete`, on top of `/decision`.

One commit per step, each passing `check`, `check-types` and `test`.

## Checks

- `bun run test`: slug, name and emoji rules (custom emoji, two emojis, a flag, a ZWJ sequence),
  category names at positions 1 and 3, the delete preview with owned and linked game roles.
- `SKIP_ENV_VALIDATION=true bun run src/lib/game-store.ts`: create, search by name and slug, update,
  footprint counts, role-in-use for each kind, delete cascade.
- By hand in a test guild: create with and without `role`; a duplicate slug; a duplicate emoji; a custom emoji; edit the
  name then the emoji (check one member's nickname); delete with a team and a member, then cancel and
  confirm; delete again after deleting a role by hand.
