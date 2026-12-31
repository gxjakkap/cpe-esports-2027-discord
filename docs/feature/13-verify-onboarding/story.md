# Story: `/verify` and `/verifystaff` onboarding

Issue: [#13](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/13).

As a participant or on-duty staff member who is a current KMUTT student, I want to run one command
and sign in with my KMUTT account, so that I get my roles and nickname without waiting for staff.

As an admin, I want every verification attempt in the log channel, so that I can follow up on
members who aren't in the roster or whose student ID is already taken.

- A member who isn't in the roster, or whose student ID or Discord account is already linked
  elsewhere, is told in Thai what to do next.
- Links are never moved automatically. Fixing a wrong link is an admin's job (`/unlink`, #15).
- Running the command again after a successful verification is harmless: it reapplies the roles and
  nickname.
