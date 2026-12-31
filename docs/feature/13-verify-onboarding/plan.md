# Plan: `/verify` and `/verifystaff` onboarding

## Order of work

Each step was one commit, plus a type refactor before step 3.

1. **Decision**: `src/lib/verify-rules.ts`, pure (no DB, no env).
   - `decideVerify({ discordUserId, isMember, inRoster, inOtherRoster, idLinkedTo, userLinkedTo })`
     → `not-member` | `not-in-roster` (with `useOther`) | `id-taken` | `user-taken` | `linked`
     (with `isNew`).
   - `verifyPage(outcome, { roster, studentId, supportName, syncTrouble })` → the Thai
     `{ ok, message }` for the result page.
   - `verifyLogEmbed(outcome, who, notes)` → the log embed, or `null` for `not-member`.
   - Test: `src/__test__/verify-rules.test.ts`.
2. **Store**: `src/lib/verify-store.ts`.
   - `lookup(db, studentId, discordUserId)`: presence in `participants` and `staff`, the link of
     the ID and the link of the account.
   - `insertLink(db, studentId, discordUserId)`: returns `false` on a unique-constraint failure (the
     race in the requirement).
   - `import.meta.main` self-check on an in-memory DB.
3. **Flow**: `src/lib/verify.ts`, `createOnSignIn(client)` → `OnSignIn`. Fetches the member from
   `DISCORD_GUILD_ID` (Unknown Member means not a member; other errors throw), loads the store
   lazily, decides, links, runs `syncMember`, logs with `logAction`, and returns the page. When
   `insertLink` loses a race it decides again against the fresh links. A sync that throws leaves
   the link and becomes a sync note. The sync and log calls stay outside the decision, so the
   decision tests need no Discord or DB.
   - Before this step, `entra.ts` types the signed-in user as `StudentUser` (`id: string`), since
     `completeSignIn` already rejects an empty ID.
4. **Commands**: `src/interactions/commands/verify.ts` and `verifystaff.ts`. `verify.ts` exports
   `signInReply(userId, kind)`, which builds the embed and the link button from
   `createSignInUrl(userId, kind)`, and `verifystaff.ts` imports it.
5. **Wire up**: `src/index.ts` starts the server with `createOnSignIn(client)` after `login`, in
   place of `stubOnSignIn`. The stub stays for the manual check in `oauth-server.ts`.
6. **Docs**: `init-design.md` (re-verify is a success, the other-roster hint, what gets logged) and
   this plan.

## Choices

- **Member check first.** The link isn't created for someone who has left the server, so a stale
  link can't block their ID later.
- **No early "already linked" check in the command.** The student ID is only known after sign-in,
  and a re-verify is harmless anyway.
- **Unique constraints over a lock.** `links.studentId` is the primary key and
  `links.discordUserId` is unique, so a racing insert fails cleanly.

## Checks

- `bun run check`, `bun run check-types`, `bun run test`.
- `SKIP_ENV_VALIDATION=true bun run src/lib/verify-store.ts`.
- By hand: the "Done when" list in [requirement.md](requirement.md#done-when).
