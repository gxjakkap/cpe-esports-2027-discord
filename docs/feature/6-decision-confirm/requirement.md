# Requirement: /decision confirmation flow for destructive commands

Scope: [#6](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/6). Design:
[Two-step confirmation](../1-initial-design/init-design.md#two-step-confirmation-decision) and
[Logging](../1-initial-design/init-design.md#logging).

This ticket builds the shared flow and `/decision`. The destructive commands themselves (#8, #9,
#10, #11, #15) use it in their own tickets.

## Proposing (a destructive command)

- The command reads the current state and builds a **plan**: a one-line summary (for example
  `delete game valorant`), the full preview text, and the action to run.
- If it can't build a plan (for example, the game doesn't exist), it replies with the error and
  registers nothing. Any pending decision is left as it was.
- Otherwise the plan becomes the admin's pending decision and the reply shows the preview, followed
  by `Run /decision confirm to apply, or /decision cancel.`
- If the admin already had a pending decision, it is dropped and the reply says so:
  `Replaced pending: <old summary>.`
- A pending decision expires 10 minutes after it was registered.

## `/decision confirm`

| situation                                      | result                                                                                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| nothing pending                                | `Nothing to confirm.`                                                                                                                        |
| pending but expired                            | `Nothing to confirm: "<summary>" expired.` The decision is dropped.                                                                          |
| the plan can't be built any more               | replies with the error (for example, the game is gone) and drops the decision                                                                |
| the rebuilt preview differs from the shown one | runs nothing. Replies `The state changed since the preview.` and the new preview, which becomes the pending decision with a fresh 10 minutes |
| the rebuilt preview matches                    | runs the action, drops the decision and replies with the action's result                                                                     |
| the action throws                              | replies `Failed: <summary>: <error>`. The decision is dropped, not retried                                                                   |

- The re-check builds the plan again from the current state and compares its preview with the one
  the admin saw. The action that runs is the rebuilt one.
- The decision is taken out before the re-check, so a second confirm sent while the first is still
  running gets `Nothing to confirm.`

## `/decision cancel`

- Pending (expired or not): drops it and replies `Cancelled: <summary>.`
- Nothing pending: `Nothing to cancel.`

## Rules

- Decisions are held in memory, keyed by Discord user ID. A restart drops them all.
- An admin can only confirm or cancel their own decision.
- `/decision` needs Administrator (`setDefaultMemberPermissions`). Replies are English and ephemeral.
- A preview too long for one message is sent in chunks under Discord's 2000-character limit.

## Logging

Each of these posts one embed to `logChannel` through `logAction` (from #5), naming the admin and
the summary:

- confirmed and ran, with the result
- confirmed but failed, with the error
- cancelled

Proposing, replacing, expiring and the changed-state retry are not logged.

## Not in this ticket

- Any destructive command. They each call the flow in their own ticket.

## Done when

- Unit tests cover replacing, expiring, confirm, cancel, a confirm after the state has changed, a
  plan that can't be rebuilt, a failing action and a double confirm.
- `bun run check`, `bun run check-types` and `bun run test` pass.
