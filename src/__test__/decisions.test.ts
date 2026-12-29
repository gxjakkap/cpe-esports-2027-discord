import { describe, expect, it, vi } from "vitest";

import {
  buildDecisionLogEmbed,
  confirmReply,
  createDecisionStore,
  formatProposal,
} from "../lib/decisions";
import type { Plan, Prepare } from "../lib/decisions";

const TEN_MINUTES = 10 * 60 * 1000;

function clock() {
  let time = 0;
  return {
    advance: (ms: number) => {
      time += ms;
    },
    now: () => time,
  };
}

/** A prepare whose preview reflects a mutable `state`, like a real command reading the server. */
function preparer(summary: string, initial = "1 team") {
  const state = { preview: initial };
  const run = vi.fn(async () => `done: ${summary}`);
  const prepare: Prepare = async () => ({ preview: state.preview, run, summary });
  return { prepare, run, state };
}

describe(createDecisionStore, () => {
  it("runs the action on confirm when nothing changed", async () => {
    const store = createDecisionStore();
    const game = preparer("delete game valorant");

    await store.propose("admin", game.prepare);
    const outcome = await store.confirm("admin");

    expect(outcome).toStrictEqual({
      kind: "ran",
      result: "done: delete game valorant",
      summary: "delete game valorant",
    });
    expect(game.run).toHaveBeenCalledOnce();
    await expect(store.confirm("admin")).resolves.toStrictEqual({ kind: "none" });
  });

  it("returns the preview and nothing replaced on a first proposal", async () => {
    const store = createDecisionStore();

    const result = await store.propose("admin", preparer("delete game valorant").prepare);

    expect(result).toMatchObject({ plan: { preview: "1 team" }, replaced: null });
  });

  it("registers nothing when the plan can't be built", async () => {
    const store = createDecisionStore();
    const game = preparer("delete game valorant");
    await store.propose("admin", game.prepare);

    const result = await store.propose("admin", async () => ({ error: "No game `lol`." }));

    expect(result).toStrictEqual({ error: "No game `lol`." });
    await expect(store.confirm("admin")).resolves.toMatchObject({ kind: "ran" });
  });

  it("replaces an admin's pending decision with a new one", async () => {
    const store = createDecisionStore();
    const first = preparer("delete game valorant");
    const second = preparer("delete team alpha");
    await store.propose("admin", first.prepare);

    const result = await store.propose("admin", second.prepare);
    await store.confirm("admin");

    expect(result).toMatchObject({ replaced: "delete game valorant" });
    expect(first.run).not.toHaveBeenCalled();
    expect(second.run).toHaveBeenCalledOnce();
  });

  it("keeps each admin's decision separate", async () => {
    const store = createDecisionStore();
    const mine = preparer("delete game valorant");
    await store.propose("admin-a", mine.prepare);

    await expect(store.confirm("admin-b")).resolves.toStrictEqual({ kind: "none" });
    expect(store.cancel("admin-b")).toBeNull();
    await expect(store.confirm("admin-a")).resolves.toMatchObject({ kind: "ran" });
  });

  it("expires a decision after 10 minutes", async () => {
    const time = clock();
    const store = createDecisionStore({ now: time.now });
    const game = preparer("delete game valorant");
    await store.propose("admin", game.prepare);

    time.advance(TEN_MINUTES);
    const outcome = await store.confirm("admin");

    expect(outcome).toStrictEqual({ kind: "expired", summary: "delete game valorant" });
    expect(game.run).not.toHaveBeenCalled();
    await expect(store.confirm("admin")).resolves.toStrictEqual({ kind: "none" });
  });

  it("still confirms just before the 10 minutes are up", async () => {
    const time = clock();
    const store = createDecisionStore({ now: time.now });
    await store.propose("admin", preparer("delete game valorant").prepare);

    time.advance(TEN_MINUTES - 1);

    await expect(store.confirm("admin")).resolves.toMatchObject({ kind: "ran" });
  });

  it("cancels a pending decision, expired or not", async () => {
    const time = clock();
    const store = createDecisionStore({ now: time.now });
    const game = preparer("delete game valorant");
    await store.propose("admin", game.prepare);
    time.advance(TEN_MINUTES);

    expect(store.cancel("admin")).toBe("delete game valorant");
    expect(store.cancel("admin")).toBeNull();
    await expect(store.confirm("admin")).resolves.toStrictEqual({ kind: "none" });
    expect(game.run).not.toHaveBeenCalled();
  });

  it("runs nothing when the state changed, and makes the new preview pending", async () => {
    const time = clock();
    const store = createDecisionStore({ now: time.now });
    const game = preparer("delete game valorant", "1 team");
    await store.propose("admin", game.prepare);
    game.state.preview = "2 teams";
    time.advance(TEN_MINUTES - 1);

    const outcome = await store.confirm("admin");

    expect(outcome).toMatchObject({ kind: "changed", plan: { preview: "2 teams" } });
    expect(game.run).not.toHaveBeenCalled();
    // The new preview gets a fresh 10 minutes.
    time.advance(TEN_MINUTES - 1);
    await expect(store.confirm("admin")).resolves.toMatchObject({ kind: "ran" });
    expect(game.run).toHaveBeenCalledOnce();
  });

  it("drops the decision when the plan can't be rebuilt", async () => {
    const store = createDecisionStore();
    let gone = false;
    const run = vi.fn(async () => "deleted");
    const prepare: Prepare = async () =>
      gone ? { error: "No game `valorant`." } : { preview: "1 team", run, summary: "delete" };
    await store.propose("admin", prepare);
    gone = true;

    const outcome = await store.confirm("admin");

    expect(outcome).toStrictEqual({
      error: "No game `valorant`.",
      kind: "error",
      summary: "delete",
    });
    expect(run).not.toHaveBeenCalled();
    await expect(store.confirm("admin")).resolves.toStrictEqual({ kind: "none" });
  });

  it("reports a failing action and drops the decision", async () => {
    const store = createDecisionStore();
    const plan: Plan = {
      preview: "1 team",
      run: async () => {
        throw new Error("Missing Permissions");
      },
      summary: "delete game valorant",
    };
    await store.propose("admin", async () => plan);

    const outcome = await store.confirm("admin");

    expect(outcome).toStrictEqual({
      error: "Missing Permissions",
      kind: "failed",
      summary: "delete game valorant",
    });
    await expect(store.confirm("admin")).resolves.toStrictEqual({ kind: "none" });
  });

  it("runs the action once when confirm is sent twice at once", async () => {
    const store = createDecisionStore();
    const game = preparer("delete game valorant");
    await store.propose("admin", game.prepare);

    const outcomes = await Promise.all([store.confirm("admin"), store.confirm("admin")]);

    expect(outcomes.map((outcome) => outcome.kind)).toStrictEqual(["ran", "none"]);
    expect(game.run).toHaveBeenCalledOnce();
  });
});

const PLAN: Plan = {
  preview: "Deletes 2 teams.",
  run: async () => "",
  summary: "delete game valorant",
};

describe(formatProposal, () => {
  it("shows the preview and how to confirm", () => {
    expect(formatProposal({ plan: PLAN, replaced: null })).toBe(
      "Deletes 2 teams.\n\nRun `/decision confirm` to apply, or `/decision cancel`.",
    );
  });

  it("says which pending decision it replaced", () => {
    expect(formatProposal({ plan: PLAN, replaced: "delete team alpha" })).toBe(
      "Replaced pending: delete team alpha.\n\nDeletes 2 teams.\n\nRun `/decision confirm` to apply, or `/decision cancel`.",
    );
  });
});

describe(confirmReply, () => {
  it.each([
    [{ kind: "none" } as const, "Nothing to confirm."],
    [
      { kind: "expired", summary: "delete game valorant" } as const,
      'Nothing to confirm: "delete game valorant" expired.',
    ],
    [{ error: "No game `valorant`.", kind: "error", summary: "x" } as const, "No game `valorant`."],
    [{ kind: "ran", result: "Deleted valorant.", summary: "x" } as const, "Deleted valorant."],
    [
      { error: "Missing Permissions", kind: "failed", summary: "delete game valorant" } as const,
      "Failed: delete game valorant: Missing Permissions",
    ],
  ])("replies to %o", (outcome, text) => {
    expect(confirmReply(outcome)).toBe(text);
  });

  it("shows the new preview when the state changed", () => {
    expect(confirmReply({ kind: "changed", plan: PLAN })).toBe(
      "The state changed since the preview.\n\nDeletes 2 teams.\n\nRun `/decision confirm` to apply, or `/decision cancel`.",
    );
  });
});

describe(buildDecisionLogEmbed, () => {
  it("names the admin, the decision and the result", () => {
    const { data } = buildDecisionLogEmbed({
      detail: "Deleted valorant.",
      result: "ran",
      summary: "delete game valorant",
      userId: "u1",
    });

    expect(data.title).toBe("Decision confirmed");
    expect(data.fields).toStrictEqual([
      { inline: true, name: "Admin", value: "<@u1>" },
      { inline: true, name: "Decision", value: "delete game valorant" },
      { name: "Result", value: "Deleted valorant." },
    ]);
  });

  it("marks a failed decision", () => {
    const { data } = buildDecisionLogEmbed({
      detail: "Missing Permissions",
      result: "failed",
      summary: "x",
      userId: "u1",
    });

    expect(data.title).toBe("Decision FAILED");
    expect(data.fields?.at(-1)).toStrictEqual({ name: "Error", value: "Missing Permissions" });
  });

  it("logs a cancel without a result", () => {
    const { data } = buildDecisionLogEmbed({ result: "cancelled", summary: "x", userId: "u1" });

    expect(data.title).toBe("Decision cancelled");
    expect(data.fields).toHaveLength(2);
  });
});
