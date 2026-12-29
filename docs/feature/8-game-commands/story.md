# Story: Games: `/game create`, `edit`, `delete`

Issue: [#8](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/8).

As an admin, I want to add, rename and remove the games of the event from inside Discord, so that each
game gets its role, manager role and category without me building them by hand, and so that removing
a game cleans up everything that hung off it.

- Later tickets build on games: imports match rows by `game_slug`, teams are created under the game's
  category, and nicknames show the game's emoji.
- A game can reuse a role that already exists in the server. The bot then never deletes or renames
  that role.
- Deleting a game is destructive, so the admin sees everything it will remove and confirms it first.
