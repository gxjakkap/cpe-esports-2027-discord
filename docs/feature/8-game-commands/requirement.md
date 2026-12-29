# Requirement: Games: `/game create`, `edit`, `delete`

Scope: [#8](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/8). Design:
[Data model > Game](../1-initial-design/init-design.md#game) and
[Admin commands](../1-initial-design/init-design.md#admin-commands).

All three are subcommands of one `/game` command, hidden from non-administrators. Replies are
ephemeral and in English.

## Inputs

| option  | rule                                                                                                                               |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `name`  | trimmed, 1–80 characters                                                                                                           |
| `slug`  | `a-z`, `0-9` and `-`, 1–20 characters, unique                                                                                      |
| `emoji` | exactly one unicode emoji (`/^\p{RGI_Emoji}$/v`), trimmed; custom emoji (`<:x:id>`), text and two emojis fail; unique across games |
| `role`  | optional; see "Linking a role"                                                                                                     |
| `game`  | the game's slug, picked through autocomplete; an unknown slug replies `No game with slug "x".`                                     |

Each invalid input replies with what is wrong and creates or changes nothing.

## `/game create name slug emoji role?`

1. Validates the inputs, including that the slug isn't taken, before any Discord call.
2. Creates, in this order:
   - the game role, named `{name}`, unless `role` is given;
   - the manager role, named `[{slug}] Manager`;
   - the category `{emoji} {name}`, hidden from `@everyone`, visible to the bot.
3. Stores the game with `roleOwned` true only if the bot created the game role, and stores the
   category at position 1.
4. If any step fails, deletes what this run created and replies with the error. No game row is left.
5. Replies with the game, its roles and category. Logs the action.

### Linking a role

A given `role` is rejected when it is:

- `@everyone`, or a managed role (a bot's or an integration's);
- at or above the bot's highest role, so the bot couldn't assign it;
- already used as a game, manager, team or department role, or as the `Participant` or `Staff` role.

## `/game edit game name? emoji?`

- At least one of `name` and `emoji` is required. Same rules as create.
- `name` renames the game role if the bot owns it, and every category of the game.
- `emoji` renames every category of the game, then resyncs every linked member who plays the game or
  manages it, so their nicknames show the new emoji.
- A linked game role and the manager role are never renamed. The slug can't change.
- Categories are named `{emoji} {name}` at position 1 and `{emoji} {name} ({position})` after.
- Only names that differ are changed, so running the same edit again fixes a rename that failed.
- Replies with what changed. Logs the action.

## `/game delete game`

Replies with a preview and registers a pending decision; nothing changes until `/decision confirm`.

The preview lists:

- the game and its slug;
- every team, with the role and the two channels that will be deleted;
- the categories that will be deleted;
- the manager role, which is deleted;
- the game role: deleted if the bot owns it, otherwise "unlinked, removed from N members";
- the number of participant rows and manager assignments removed, and the number of linked members
  whose roles and nickname will be resynced;
- channels in the game's categories that the bot didn't create; they are kept, without a category.

On confirm:

1. Re-checks that the game still exists. If it's gone, replies so and does nothing.
2. Removes a linked game role from every member who has it.
3. Deletes the team channels, team roles, categories, manager role and the game role if owned.
   Something already deleted by hand counts as done.
4. Deletes the game row. The database removes its teams, categories, participant rows and manager
   assignments.
5. Resyncs the members found in the preview step, so their nicknames lose the game's emoji.
6. Replies with what was removed. Logs the action.

If any Discord call in step 2 or 3 fails, the bot still tries the rest, then leaves the game row in
place, skips steps 4 and 5 and replies with the failed calls. Running the delete again picks up where
it stopped. `/decision` logs the result.

## Autocomplete

- Matches the typed text against name and slug, case-insensitively, anywhere in the string.
- Up to 25 games, in creation order. Each shows as `{emoji} {name} ({slug})` with the slug as value.

## Out of scope

- Overflow categories are created by team creation (the import ticket). Edit and delete already
  handle them.
- `/game mgr assign` and `unassign`.
