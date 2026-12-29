# Plan: Departments: `/department create`, `edit`, `delete`

Starts once #8 (games) is merged: it reuses that ticket's helpers.

## Files

| file                                      | holds                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `src/lib/department-rules.ts`             | pure: the delete preview and the barred-overlap report text                 |
| `src/__test__/department-rules.test.ts`   | vitest for the above                                                        |
| `src/lib/department-store.ts`             | Drizzle queries on `departments`; `import.meta.main` self-check             |
| `src/interactions/commands/department.ts` | the `/department` builder, subcommand dispatch, Discord calls, autocomplete |

No schema change: `departments` already has `slug` (unique), `name`, `barred`, `roleId` and
`roleOwned` (#4), and `staff_departments` cascades on delete.

## Reused from #8

- `parseName`, `parseSlug` from `game-rules.ts`.
- `linkedRoleProblem`: its messages say "game role". Give it the noun to use (`"game"` or
  `"department"`), so the department path doesn't say "game".
- `isRoleInUse` from `game-store.ts`: it already checks department roles.

## `department-store.ts`

- `getDepartmentBySlug(slug)`, `searchDepartments(text)` (like `searchGames`).
- `createDepartment(values)`, `updateDepartment(id, { name?, barred? })`, `deleteDepartment(id)`.
- `getFootprint(department)`: staff row count and the sorted Discord user IDs of linked staff in it.
- `getBarredOverlaps(departmentId)`: students in the department who are also participants, with
  nickname, their games' emoji and name, and their link, sorted by student ID. #11 can reuse it.

## Discord calls

- Create: `guild.roles.create({ name, permissions: [] })`, deleted again if the insert throws.
- Edit: `role.setName` on an owned role, fetched by stored ID. Defer the reply.
- Delete: `runBestEffort` steps (`best-effort.ts`), with `10011` (Unknown Role) counted as success.
  A linked role is removed per member after `guild.members.fetch()` in `retryOnGatewayRateLimit`.
- The overlap report can run past 2000 characters, so it goes through `replyInChunks`.

## Dependencies

| uses                                                         | from | used by                                |
| ------------------------------------------------------------ | ---- | -------------------------------------- |
| `decisions.propose`, `formatProposal`, `replyInChunks`       | #6   | delete; edit uses only `replyInChunks` |
| `loadSyncData`, `syncMember` (`member-state.ts`)             | #7   | delete confirm                         |
| `logAction`                                                  | #5   | create, edit                           |
| `parseName`, `parseSlug`, `linkedRoleProblem`, `isRoleInUse` | #8   | create                                 |

- Sync strips only roles the DB knows. Confirm removes a linked role from members before the row is
  deleted, as `/game delete` does.

## Order of work

1. `linkedRoleProblem` takes the noun.
1. `department-rules.ts` and its tests.
1. `department-store.ts` and its self-check.
1. `/department create` and autocomplete.
1. `/department edit`, with the overlap report.
1. `/department delete`, on top of `/decision`.
1. Design doc: name `/department edit department name? barred?` in the admin command table.

One commit per step, each passing `check`, `check-types` and `test`.

## Checks

- `bun run test`: the delete preview with owned and linked roles; the overlap report with none, one
  linked and one unlinked student.
- `SKIP_ENV_VALIDATION=true bun run src/lib/department-store.ts`: create, search by Thai name and
  slug, update, footprint, overlaps (staff-only, both rosters, another department), delete cascade
  that keeps the staff record.
- By hand in a test guild: create with and without `role`; a duplicate slug; rename an owned and a
  linked role; toggle barred on with an overlapping member; delete, cancel, confirm; delete after
  removing the role by hand.
