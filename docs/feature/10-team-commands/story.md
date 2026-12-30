# Story: Teams: role and private channels, `/team delete`, `/team list`

Issue: [#10](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/10).

As an admin, I want every team to get its own role and private text and voice channels when the
roster names it, so that teammates can talk without opponents or other staff reading along.

- Teams appear during CSV import (#11). This ticket builds the team creation the import calls. It
  adds no `/team create` command.
- Only the team and that game's managers see the team's channels. A staff member who also competes
  can't see the other teams.
- An admin can remove a team that shouldn't exist, after seeing what goes with it, and can check
  which members of each team have verified.
