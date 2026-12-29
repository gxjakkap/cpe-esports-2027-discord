# Plan: member sync

## Order of work

Each step is one commit.

1. **Helpers from the reference.** Port `src/lib/best-effort.ts` and `src/lib/gateway-retry.ts`
   from bmhk-2026 with their tests. The design already lists both as kept.
2. **Nickname builder** — `src/lib/nickname.ts`, pure.
   - `cohort(studentId): string | null`.
   - `buildNickname({ staff, nickname, studentId, emojis }): string` applies the format and the
     32-unit trim from the requirement, splitting graphemes with `Intl.Segmenter`.
   - Test: `src/__test__/nickname.test.ts`.
3. **Sync planner** — `src/lib/member-sync.ts`, no DB import.
   - `MemberState` holds the student ID and two optional parts:
     - `participant`: nickname, and per game its id, emoji, role and team role.
     - `staff`: nickname, department roles, and per managed game its id, emoji and manager role.
   - `planSync(state, roles, current)` takes the managed role ids, the base roles and the guild's
     role ids, plus the member's current roles and nickname. It returns `add`, `remove`, `warnings`
     and `nickname`, which is null when it's already right or the member is in neither roster.
   - `applySync(member, plan)`: up to three best-effort steps (`roles.add`, `roles.remove`,
     `setNickname`), each skipped when empty. Returns the failed labels.
   - Test: `src/__test__/member-sync.test.ts` covers `planSync`.
4. **DB loader** — `src/lib/member-state.ts`.
   - `loadSyncData(db)`: reads every table sync needs in one go and returns the managed role ids
     plus `stateFor(studentId)`. Used for one member and for all of them.
   - `syncMember(member)`: looks up the link, loads, plans, applies; returns `{ linked: false }` or
     `{ linked: true, plan, failed }`. Handlers import this module lazily.
   - `import.meta.main` self-check: seeds a migrated in-memory DB and checks the state of a
     participant, a staff member, a member in both rosters and an unlinked user.
5. **Rejoin** — `src/events/guild-member-add.ts` calls `syncMember` and logs failures to the
   console.
6. **`/resync`** — `src/interactions/commands/resync.ts`. Defers the reply. Without `user`, fetches
   all members with `retryOnGatewayRateLimit(() => guild.members.fetch())`, loads the data once and
   syncs each linked member in turn. The report is built by a pure `formatResyncReport` (tested) and
   split with `chunkLines`.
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
