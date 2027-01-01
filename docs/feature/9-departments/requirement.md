# Requirement: Departments: `/department create`, `edit`, `delete`

Scope: [#9](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/9). Design:
[Data model > Department](../1-initial-design/init-design.md#department) and
[Admin commands](../1-initial-design/init-design.md#admin-commands).

All three are subcommands of one `/department` command, hidden from non-administrators. Replies are
ephemeral and in English. They follow `/game` ([8-game-commands](../8-game-commands/requirement.md))
wherever the two overlap.

## Inputs

| option       | rule                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| `name`       | trimmed, 1–80 characters; Thai is fine (ประชาสัมพันธ์)                                                     |
| `slug`       | `a-z`, `0-9` and `-`, 1–20 characters, unique among departments                                            |
| `barred`     | boolean; required on create                                                                                |
| `role`       | optional; rejected for the same reasons as a game role (`@everyone`, managed, at or above the bot, in use) |
| `department` | the slug, picked through autocomplete; an unknown slug replies `No department with slug "x".`              |

Each invalid input replies with what is wrong and changes nothing.

## `/department create name slug barred role?`

1. Validates the inputs, including that the slug isn't taken, before any Discord call.
2. Creates a role named `{name}` with no permissions, unless `role` is given.
3. Stores the department, with `roleOwned` true only if the bot created the role. If the insert
   fails, deletes the role it just created.
4. Replies with the department, its role and whether it is barred. Logs the action.

## `/department edit department name? barred?`

- At least one of `name` and `barred` is required.
- `name` renames the role if the bot owns it. A linked role keeps its name.
- `barred` sets the flag. Setting it to the value it already has changes nothing and says so.
- Turning `barred` **on** replies with the overlaps that now conflict: every student in this
  department who is also in the participant roster, with their student ID, nickname, the games
  they play and their Discord mention if linked. Nobody is removed or resynced.
- Turning `barred` **off** reports nothing; it can't create a conflict.
- No resync: department names and the flag aren't part of nicknames or roles.
- Replies with what changed. Logs the action.

## `/department delete department`

Replies with a preview and registers a pending decision; nothing changes until `/decision confirm`.

The preview lists:

- the department, its slug and whether it is barred;
- the role: deleted if the bot owns it, otherwise "unlinked, removed from N members";
- the number of staff rows removed, and the number of linked members whose roles and nickname will
  be resynced.

On confirm:

1. Re-checks that the department still exists and the preview is unchanged (`/decision`).
2. Removes a linked role from every member who has it, or deletes the owned role. A role already
   deleted by hand counts as done.
3. If a Discord call failed, leaves the row in place and replies with the failed calls. Running the
   delete again picks up where it stopped.
4. Deletes the row. The database removes its staff rows. Staff records stay, even with no
   department left.
5. Resyncs the members found in the preview, then replies with what was removed. `/decision` logs it.

## Autocomplete

- Matches the typed text against name and slug, case-insensitively, anywhere in the string.
- Up to 25 departments, in creation order, shown as `{name} ({slug})` with the slug as value.

## Out of scope

- Seeding the known departments. Admins create them with `/department create`.
- Rejecting barred overlaps on import: that's the import ticket (#11).
- Game managers having to come from กิจกรรมและการแข่งขัน: not enforced, decided on #16.
