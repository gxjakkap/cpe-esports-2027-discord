# Story: member sync

Issue: [#7](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/7).

As an organiser, I want every linked member's roles and nickname to follow what the database says,
so that nobody has to fix them by hand after a roster change, a rejoin or a mistake.

- A participant's nickname shows their name, cohort and the games they play, so staff and
  opponents can tell who someone is at a glance.
- An on-duty staff member is marked `[Staff]` and shows the games they manage.
- Someone who leaves and rejoins the server gets their roles and nickname back without having to
  verify again.
- When roles or nicknames drift (an admin edits a member, a game is renamed, an import changes a
  row), one admin command puts everyone back in line and reports what it couldn't fix.
- Later features (verify, link, import, game edit) call the same sync, so they all agree on what a
  member should look like.
