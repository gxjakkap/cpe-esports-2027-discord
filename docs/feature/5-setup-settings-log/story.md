# Story: /setup, typed /settings, action log, verify channel and prompt

Issue: [#5](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/5).

As an organiser setting up the participant server, I want one place to create the base roles and
point the bot at its channels, so that onboarding, logging and moderation work without editing
the database by hand.

- An admin runs `/setup` once to get the `Participant` and `Staff` roles, or to link roles that
  already exist.
- An admin picks the log, honeypot, verify and support channels from a fixed list in `/settings`,
  so a typo in a key can't create a setting nothing reads.
- Every important action lands in one log channel, so the team can see what the bot did.
- New members arriving in the verify channel see a Thai prompt telling them which command to run,
  and the channel stays clean because their chatter is deleted.
- When something isn't configured yet, the admin is told exactly which setting to fix instead of
  getting a silent failure.
