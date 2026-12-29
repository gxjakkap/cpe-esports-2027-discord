# Plan: /decision confirmation flow for destructive commands

Based on `feat/settings-and-log` (#5) for `logAction`, so it merges after #5.

## Order of work

Each step was one commit.

1. `src/lib/decisions.ts` (no database import, so tests can load it):
   - `Plan` (`summary`, `preview`, `run`) and `Prepare`, which builds a plan from the current state
     or returns `{ error }`.
   - `createDecisionStore({ now?, ttlMs? })` with `propose`, `confirm` and `cancel`. The store is a
     `Map` keyed by user ID. Expiry is checked when an entry is read, with no timers. `confirm`
     deletes the entry before its first `await`, then calls `prepare` again and compares the
     `preview` strings.
   - `decisions`: the one shared store.
   - The text for replies and the log: `formatProposal`, `confirmReply`, `buildDecisionLogEmbed`
     (fields clipped to 1024 characters), and `replyInChunks`, which splits ephemeral replies at
     2000 characters with `chunkLines` and works after a reply or a defer.
2. `/decision` in `src/interactions/commands/decision.ts`. `confirm` defers first, because running
   the action can take longer than Discord's 3 seconds. Ran, failed and cancelled go through
   `logAction`.
3. Docs: the re-check rule and the log rule in `init-design.md`, and this plan.

## Using it from a destructive command

```ts
const result = await decisions.propose(interaction.user.id, prepare);
await replyInChunks(interaction, "error" in result ? result.error : formatProposal(result));
```

`prepare` reads the state and returns `{ summary, preview, run }`. The preview must be built the
same way on every call (sorted, no timestamps), or every confirm will see a change.

## Tests

`src/__test__/decisions.test.ts`, with a fake clock: replacing, per-admin keys, the 10-minute
boundary, cancel, the changed state, a plan that can't be rebuilt, a failing action, a double
confirm, and the reply and log texts.

## Checks

- `bun run check`, `bun run check-types`, `bun run test`.
