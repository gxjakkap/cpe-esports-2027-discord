# Plan: Teams: role and private channels, `/team delete`, `/team list`

Stacked on `feat/departments` (#9) for `src/lib/admin-command.ts`. Rebase onto `main` once it
merges.

## Files

| file                                | holds                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/team-rules.ts`             | pure: `parseTeamName`, `teamSlug`, `teamRoleName`, `pickCategory`, `formatDeletePreview`, `formatTeamList`                      |
| `src/__test__/team-rules.test.ts`   | vitest for the above                                                                                                            |
| `src/lib/team-store.ts`             | Drizzle queries on `teams`; `import.meta.main` self-check                                                                       |
| `src/lib/team-create.ts`            | `createTeam(db, guild, game, name, reason)`: the Discord calls and rollback; throws on a bad or taken name; #11 loads it lazily |
| `src/interactions/commands/team.ts` | the `/team` builder, `delete` and `list`, autocomplete                                                                          |

No schema change. `teams` has `(gameId, name)` unique and `participant_games.teamId` is
`set null` on delete (#4). `game_categories` already holds overflow positions.

## `team-store.ts`

- `getTeam(db, gameId, name)` (exact and case-sensitive, like the unique key), `listTeams(db, gameId)`.
- `searchTeams(db, gameId, text)`: `instr` on the lowercased name, by `id`, limit 25.
- `insertTeam(db, team, newCategory?)`: the team and an overflow `game_categories` row in one
  transaction.
- `deleteTeam(db, id)`, `countTeamRows(db, teamId)`.
- `listTeamMembers(db, gameId)`: each player of the game with nickname, team ID and linked Discord
  ID, joined through `links`.

## Discord calls

- `privateOverwrites(guild)` in `admin-command.ts`: `@everyone` denied, the bot allowed View, Manage
  Channels and Manage Roles. `/game create` and overflow categories use it as is; team channels add
  the team role and the manager role.
- `pickCategory(categories)`: the first position with at most 48 children, else the next position.
  Counts come from `guild.channels.cache` by `parentId`.
- Order: the overflow category (if needed), the role, the text channel, the voice channel.
- Channels: `guild.channels.create({ parent, permissionOverwrites, type })`, `GuildText` then
  `GuildVoice`. Created resources go in a list, deleted in reverse on error, as in `/game create`.
- Delete: `removal` steps from `admin-command.ts` (Unknown Channel and Unknown Role count as done).

## Reused

| uses                                                            | from         |
| --------------------------------------------------------------- | ------------ |
| `reply`, `errorText`, `removal`                                 | #9 refactor  |
| `getGameBySlug`, `searchGames`, `getCategories`, `categoryName` | #8           |
| `decisions.propose`, `formatProposal`, `replyInChunks`          | #6           |
| `plural`                                                        | `game-rules` |

`replyInChunks` gains an `ephemeral` flag (default true) so `/team list public` can be split too.

## Order of work

1. `team-rules.ts` and its tests.
1. `team-store.ts` and its self-check.
1. The shared category overwrites, then `createTeam`.
1. `/team list` and autocomplete.
1. `/team delete`, on top of `/decision`.
1. Design doc: the bot overwrite, the derived text channel name, overflow by two slots, `public?` on
   `/team list`.

One commit per step, each passing `check`, `check-types` and `test`.

## Checks

- `bun run test`: team name length, slug (spaces, Thai, mixed case), role name, category pick (main
  has room, main full, overflow full, 48 vs 49 children), preview and list text.
- `SKIP_ENV_VALIDATION=true bun run src/lib/team-store.ts`: insert with and without overflow, search,
  list with linked and unlinked members, delete leaves rows with `teamId` null.
- By hand: `createTeam` has no command until #11, so run it once from a scratch script against the
  test guild. Then `/team list` with and without `public`; `/team delete`, cancel, confirm; delete
  again after removing a channel by hand.
