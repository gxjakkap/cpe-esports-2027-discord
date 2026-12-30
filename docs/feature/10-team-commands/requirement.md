# Requirement: Teams: role and private channels, `/team delete`, `/team list`

Scope: [#10](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/10). Design:
[Data model > Team](../1-initial-design/init-design.md#team) and
[Admin commands](../1-initial-design/init-design.md#admin-commands). Follows `/game`
([8-game-commands](../8-game-commands/requirement.md)) wherever the two overlap.

## Creating a team

No command. The import (#11) calls it with a game and a team name.

| input  | rule                                                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------ |
| `name` | trimmed, 1–77 characters, so the role name `[{game slug}] {name}` fits Discord's 100; unique within the game |

It creates, in this order:

1. the role `[{game slug}] {name}`, with no permissions;
2. the text channel `{team slug}`: the name lowercased, with each run of whitespace turned into `-`;
3. the voice channel `{name}`.

Both channels go in the first of the game's categories with room for two more channels. Discord
caps a category at 50, so if none has room, the bot creates the next overflow category
`{emoji} {game name} ({n})`, with the same permissions as the main one. Text and voice stay together.

Permissions on both channels:

| who              | access                                              |
| ---------------- | --------------------------------------------------- |
| `@everyone`      | denied View Channel                                 |
| team role        | allowed View Channel                                |
| game Manager     | allowed View Channel                                |
| the bot (member) | allowed View Channel, Manage Channels, Manage Roles |

Nothing else, not even the Staff role. The bot needs its own overwrite to manage the channels without
Administrator.

- Then it stores the team and any new overflow category together.
- If a step fails, it deletes what this run created, in reverse, and stores nothing.
- A missing game category (deleted by hand) fails the create and names that category.

## `/team delete game team`

Replies with a preview and registers a pending decision; nothing changes until `/decision confirm`.

The preview lists the team, its game, the role and both channels to be deleted, and the number of
participant rows that lose the team. Those players stay in the game.

On confirm:

1. Re-checks that the team still exists and the preview is unchanged (`/decision`).
2. Deletes both channels and the role. Anything already deleted by hand counts as done.
3. If a Discord call failed, keeps the team row and replies with the failed calls. Running the delete
   again picks up where it stopped.
4. Deletes the team row. The database clears the team from its members' rows (`set null`).
5. Replies with what was removed. `/decision` logs it.

No resync: deleting the role removes it from members, and team names aren't in nicknames. An empty
overflow category is kept, and the next team created reuses it.

## `/team list game public?`

- Every team of the game, in creation order: name, role, text channel, then its members.
- Each member: student ID, nickname, in-game name and identifier (#11), and their mention if
  linked, otherwise `unverified`.
- A `No team` group for players of the game who have no team, if there are any.
- A total line: `{linked} of {players} verified`.
- Ephemeral unless `public` is true. Pings nobody. Long lists are split under 2000 characters.

## Autocomplete

- `game`: as `/game`.
- `team`: teams of the game typed in `game`, matched against the name case-insensitively anywhere
  in it. Up to 25, in creation order. Nothing if `game` isn't a known slug yet.
- An unknown game replies `No game with slug "x".`; an unknown team replies `No team "x" in {game}.`

## Out of scope

- Renaming teams (design "Open items").
- Moving a player between teams: that's the import or `/participant remove` (#15).
- Server-wide caps (500 channels, 250 roles) are left to Discord's own error.
