# Story: `/link`, `/unlink`, `/participant remove`

Issue: [#15](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/15).

As an admin, I want to fix links and roster membership by hand, so that people the sign-in flow
can't handle still get onboarded, and mistakes can be undone without editing the database.

- **Link by hand**: externals, alumni (until #14) and members whose Microsoft account is broken
  can't verify themselves. An admin links their Discord account to their roster record, and they get
  the same roles and nickname as a verified member.
- **Unlink**: a link made to the wrong account, or a staff member taken off duty, is undone in one
  command. The member loses every role the bot manages and their nickname is cleared, and the
  student ID can be linked again.
- **Remove from a game**: a player who drops out of one game comes off that game's roster and loses
  its game and team roles. Other games are not affected. The import can't do this, because it never
  deletes rows.
- Unlinking and removing are destructive, so the admin sees what will change first and confirms
  with `/decision`. Every action ends up in `logChannel`.
