# Plan: member sync

## Order of work

Each step was one commit.

1. **Helpers from the reference.** Port `src/lib/best-effort.ts` and `src/lib/gateway-retry.ts`
   from bmhk-2026 with their tests. The design already lists both as kept.
2. **Nickname builder** — `src/lib/nickname.ts`, pure.
   - `cohort(studentId): string | null`.
   - `buildNickname({ staff, nickname, studentId, games })`: `games` is `{ gameId, emoji }[]`, sorted
     by `gameId` inside, so ordering lives in one place. Applies the format and the 32-unit trim
     from the requirement, splitting graphemes with `Intl.Segmenter`.
   - Test: `src/__test__/nickname.test.ts`.
3. **Sync planner** — `src/lib/member-sync.ts`, no DB import.
   - `MemberState` holds the student ID and two optional parts:
     - `participant`: nickname, and per game its id, emoji, role and team role.
     - `staff`: nickname, department roles, and per managed game its id, emoji and manager role.
   - `planSync(state, roles, current)` takes the managed role ids, the base roles and the guild's
     role ids, plus the member's current roles and nickname. It returns `add`, `remove`, `warnings`
     and `nickname`, which is null when it's already right or the member is in neither roster.
   - `applySync(member, plan)`: up to three best-effort steps (`roles.add`, `roles.remove`,
     `setNickname`), each skipped when empty. Returns the failed labels. `isNoop(plan)` says
     whether there is anything to apply.
   - Test: `src/__test__/member-sync.test.ts` covers `planSync`.
4. **DB loader** — `src/lib/member-state.ts`.
   - `loadSyncData(db)`: reads the base roles and every table sync needs in one go. Returns the
     links (Discord user id → student ID), the managed role ids and `stateFor(studentId)`.
   - `syncMember(member, data?)`: looks up the link, plans, and applies unless it's a no-op; returns
     `{ linked: false }` or `{ linked: true, studentId, plan, failed }`. `data` defaults to a fresh
     load, and `/resync` passes one load for all members. Handlers import this module lazily.
   - `import.meta.main` self-check: seeds a migrated in-memory DB and checks the links, the managed
     set, and the state of a participant with a team, a member in both rosters and a linked ID in
     neither roster.
5. **Rejoin** — `src/events/guild-member-add.ts` calls `syncMember` and logs failures to the
   console.
6. **`/resync`** — `src/interactions/commands/resync.ts`. Defers the reply. Without `user`, fetches
   all members with `retryOnGatewayRateLimit(() => guild.members.fetch())`, loads the data once and
   syncs each linked member in turn. A member counts as updated when the plan wasn't a no-op and
   nothing failed. The replies come from pure `formatSyncResult` and `formatResyncReport` (tested in
   `src/__test__/resync.test.ts`) and are split with `chunkLines`. If the reply can't be sent, the
   report goes to the console.
7. **Docs**: `init-design.md` and this plan.

## Choices

- **Add and remove, not `roles.set`.** Two calls at most, and a role another bot adds between the
  fetch and the write isn't lost.
- **Load the whole roster each time.** A few thousand rows at most, so one read beats a query per
  member. `ponytail:` comment in the loader; switch to per-student queries if it shows up in timing.
- **UTF-16 length** for the 32 limit, so the check can only be stricter than Discord's.
- **Members already correct cost no API calls**, which keeps a full `/resync` short after the first
  run. A first run over hundreds of members can still run past the 15-minute interaction token; the
  report then goes to the console. Revisit if that happens in practice.

## Changes from the reference

| reference (bmhk-2026)                                | here                                    |
| ---------------------------------------------------- | --------------------------------------- |
| nicknames built by the API server                    | built in the bot from the DB            |
| `/repairparticipantnickname`, `/repairstaffnickname` | one `/resync user?`, roles and nickname |
| repair fixes nicknames only                          | sync fixes roles and nicknames          |
| no rejoin handling                                   | `guildMemberAdd` resyncs linked members |

## Checks

- `bun run check`, `bun run check-types`, `bun run test`.
- `SKIP_ENV_VALIDATION=true bun run src/lib/member-state.ts`.
- By hand: the "Done when" list in [requirement.md](requirement.md#done-when).
