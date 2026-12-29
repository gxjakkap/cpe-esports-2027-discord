# Plan: /decision confirmation flow for destructive commands

Based on `feat/settings-and-log` (#5) for `logAction`, so it merges after #5.

## Shape

`src/lib/decisions.ts`, with no Discord or database imports so tests can load it:

```ts
interface Plan {
  summary: string;
  preview: string;
  run: () => Promise<string>; // the result text
}
type Prepare = () => Promise<Plan | { error: string }>;

createDecisionStore({ now?, ttlMs? }) => {
  propose(userId, prepare): Promise<{ plan; replaced: string | null } | { error }>;
  confirm(userId): Promise<ConfirmOutcome>; // none | expired | error | changed | ran | failed
  cancel(userId): string | null; // the dropped summary
}
```

- A `Map<userId, { prepare, plan, expiresAt }>`. Expiry is checked when the decision is read, with
  no timers.
- `confirm` deletes the entry first, then calls `prepare` again and compares `preview` strings.
- One module-level store instance is exported for the commands to share.

`src/interactions/commands/decision.ts`: the `confirm` and `cancel` subcommands. It turns each
outcome into the reply text from the requirement, splits long previews with `chunkLines`, and calls
`logAction` for ran, failed and cancelled.

A destructive command (in a later ticket) calls `propose` with its own `prepare`, and replies with
a shared `formatProposal` helper from `decisions.ts`.

## Order of work

1. `src/lib/decisions.ts` and `src/__test__/decisions.test.ts`, with a fake clock.
2. `/decision` command, plus the log embed builder (tested).
3. Docs: link this ticket from `init-design.md` if anything there changed.

## Checks

- `bun run check`, `bun run check-types`, `bun run test`.
