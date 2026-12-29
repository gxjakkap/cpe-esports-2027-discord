# Story: KMUTT Entra sign-in callback server

Issue: [#12](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/12).

As a participant or on-duty staff member who is a current KMUTT student, I want to prove who I am by
signing in with my KMUTT Microsoft account, so that the bot can find me in the roster without me typing
a student ID or anyone checking it by hand.

As the developer, I want this sign-in built once and handed to the verify flows (#13) as a single
callback, so that `/verify` and `/verifystaff` only decide what to do with a signed-in KMUTT user.

- Only the KMUTT tenant can sign in. A personal Microsoft account or another organisation's account
  is refused.
- A sign-in link can't be reused, forged, or used to verify someone else's Discord account.
- The member sees the outcome in Thai in the browser tab they signed in with.
