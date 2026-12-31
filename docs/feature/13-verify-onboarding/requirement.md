# Requirement: `/verify` and `/verifystaff` onboarding

Scope: [#13](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/13). Design:
[Onboarding](../1-initial-design/init-design.md#onboarding). Builds on the sign-in from
[#12](../12-entra-sign-in/requirement.md) and the sync from [#7](../7-member-sync/requirement.md).

## Commands

| command        | roster       | description (Thai)        |
| -------------- | ------------ | ------------------------- |
| `/verify`      | participants | ยืนยันตัวตนผู้เข้าแข่งขัน |
| `/verifystaff` | staff        | ยืนยันตัวตนทีมงาน         |

- Visible to everyone, usable in the server only. The reply is ephemeral and Thai.
- The reply is a short embed and one link button, **เข้าสู่ระบบด้วยบัญชี KMUTT**, pointing to the
  sign-in URL for that Discord user and roster. The link works for 10 minutes.
- No Alumni button yet. #14 adds it to `/verify`.

## After sign-in

The sign-in callback hands over `{ discordUserId, kind, user }`, and `user.id` is the student ID.
The checks below run in order, and the first one that fails decides the result.

| #   | check                                                                                                    | result page (Thai, gist)                             | logged |
| --- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------ |
| 1   | the Discord user is a member of the server                                                               | join the server first, then run the command again    | no     |
| 2   | the student ID is in the roster for `kind`                                                               | not in the roster; contact staff in `supportChannel` | yes    |
| 3   | the ID is linked to another account, or the account to another ID                                        | already linked; contact staff                        | yes    |
| 4   | (passed) link the account and the ID, unless they are already linked to each other, then run member sync | verified; welcome                                    | yes    |

- **Not in the roster** (2): if the ID is in the other roster, the page also says to use the other
  command (`/verifystaff` or `/verify`). `supportChannel` is shown as `#name` when it's set and still
  exists, and as "the support channel" otherwise.
- **Already linked to each other** (4): this isn't an error. It counts as a success and reruns sync.
  This also covers a member in both rosters who runs the second command: sync already gave them the
  roles of both rosters.
- **Sync problems** (4): the link stays. When a sync step failed or `participantRole` or `staffRole`
  isn't set, the success page adds a note to contact staff. The details go to the log.
- An alumni row (`alumni=true`) that signs in with KMUTT is accepted like any other row.
- Two sign-ins racing for the same ID or account: the database's unique constraints decide, and the
  loser gets "already linked".
- An unexpected error shows the existing "something went wrong" page from #12 and is printed to the
  console.

## Log (`logChannel`, English)

One embed per logged attempt:

- **Verified**: the user, student ID, roster, and whether the link is new or existing. Sync warnings
  and failures are included.
- **Verification rejected**: the user, student ID, roster, and the reason (`not in roster`, or
  `already linked`, naming the other account or ID).

When `logChannel` is unset or broken, this only warns on the console (`logAction`).

## Not in this ticket

- The Alumni button and modal (#14).
- `/link`, `/unlink` (#15).
- Telling the member the result in Discord: only the browser page shows it.

## Done when

- `bun run check`, `bun run check-types` and `bun run test` pass.
- Unit tests cover the decision table: not a member, not in the roster (with and without the
  other-roster hint), ID taken, account taken, already linked to each other, new link.
- By hand in a test guild with a roster imported: `/verify` with a KMUTT account in the roster gets
  roles and nickname and a log entry; running it again says verified; an ID outside the roster and an
  ID linked to another account both show their Thai page and get a log entry; `/verifystaff` does the
  same against the staff roster.
