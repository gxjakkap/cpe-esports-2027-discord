# Story: CSV roster import for participants and staff

Issue: [#11](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/11).

As an admin, I want to load the participant and staff rosters from the spreadsheets registration
already keeps, so that onboarding can match students against them and the bot can build teams.

- Rosters change during registration. Re-importing an updated sheet adds the new rows and updates the
  changed ones, without deleting anyone. Removals go through their own commands.
- A bad sheet must not half-apply. The admin gets every problem at once, by line number, fixes the
  sheet and imports again.
- An import can create dozens of teams and change many members, so the admin sees what it will do
  and confirms it first.
- Staff from barred departments may not compete. The import catches that whichever roster arrives
  second.
