# Plan: Games: `/game create`, `edit`, `delete`

## Files

| file                                | holds                                                                                                                |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `src/lib/game-rules.ts`             | pure: input checks (name, slug, emoji), `categoryName(emoji, name, position)`, `managerRoleName(slug)`, preview text |
| `src/__test__/game-rules.test.ts`   | vitest for the above                                                                                                 |
| `src/lib/game-store.ts`             | Drizzle queries on `games` and `game_categories`; `import.meta.main` self-check                                      |
| `src/interactions/commands/game.ts` | the `/game` builder, subcommand dispatch, the Discord calls, autocomplete                                            |

One schema change: `games.emoji` becomes unique (migration `game-emoji-unique`), so the database
rejects a second game with the same emoji, as it does for slugs.

## `game-store.ts`

- `createGame(values, categoryId)`: inserts the game and its position-1 category in one transaction.
- `getGameBySlug(slug)`, `searchGames(text)` (name or slug `like`, ordered by `id`, limit 25).
- `updateGame(id, { name?, emoji? })`.
- `deleteGame(id)`: the cascades from #4 do the rest.
- `getCategories(gameId)`, ordered by position.
- `getGameFootprint(gameId)`: teams (role and channel IDs), counts of participant rows and manager
  assignments, and the Discord user IDs (through `links`) of linked participants and managers. Used by
  the edit resync and by the delete preview and confirm.
- `isRoleInUse(roleId)`: any game, manager, team or department role, or the `participantRole` and
  `staffRole` settings.

The command file loads this module with `await import(...)`, as `setup.ts` does.

## Discord calls

- Create: `guild.roles.create({ name })`, then `guild.channels.create({ type: GuildCategory,
permissionOverwrites: [@everyone deny ViewChannel, bot allow ViewChannel + ManageChannels +
ManageRoles] })`. Created IDs go into a local list. On error, delete them in reverse and rethrow.
- Edit: `role.setName`, `category.setName`, both fetched by stored ID.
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
