# Story: Admin reads: `/lookup` and `/unverified`

Issue: [#17](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/17).

As an admin, I want to see everything the bot knows about one student or one Discord account, and
who on the rosters still hasn't verified, without opening the database.

- When a member asks for help in the support channel, the admin needs their record at a glance:
  which rosters they're on, their games and teams, departments, managed games, and whether they're
  linked and still in the server.
- An alumni member who is locked out shows up as failed attempts, so the admin knows to run
  `/alumni unlock`.
- Before the event, staff chase whoever hasn't verified. They need that list for one game or for
  everyone, and sometimes posted in a channel for the team leads to see.
- Both commands only read. They change nothing and log nothing.
