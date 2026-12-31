# Story: `/game mgr assign` and `unassign`

Issue: [#16](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/16).

As an admin, I want to say which staff member manages which game, so that each game's manager can
see its team channels and players can tell who to ask.

- **Assign**: an admin makes a linked staff member the manager of a game. They get the game's
  manager role, which opens every team channel of that game, and the game's emoji in their staff
  nickname.
- **Unassign**: a manager who moves to another game, or goes off duty, loses the role and the emoji
  in one command.
- **Fair play**: a manager can see every team's private channels, so nobody can manage a game they
  play in.
- The assignment is stored against the student ID, so it survives the member leaving and rejoining.
  Every change ends up in `logChannel`.
