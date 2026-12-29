import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { signState, verifyState } from "../lib/oauth-state";
import type { StatePayload } from "../lib/oauth-state";

const SECRET = "a".repeat(32);
const NOW = 1_800_000_000_000;
const PAYLOAD: StatePayload = {
  discordUserId: "123456789012345678",
  exp: NOW + 600_000,
  kind: "staff",
};

describe("oauth state", () => {
  it("round-trips a valid state for both kinds", () => {
    expect(verifyState(signState(PAYLOAD, SECRET), SECRET, NOW)).toEqual(PAYLOAD);
    const participant = { ...PAYLOAD, kind: "participant" as const };
    expect(verifyState(signState(participant, SECRET), SECRET, NOW)).toEqual(participant);
  });

  it("rejects a tampered body", () => {
    const [, sig] = signState(PAYLOAD, SECRET).split(".");
    const forged = Buffer.from(JSON.stringify({ e: PAYLOAD.exp, k: "s", u: "999" })).toString(
      "base64url",
    );
    expect(verifyState(`${forged}.${sig}`, SECRET, NOW)).toBeNull();
  });

  it("rejects a tampered signature", () => {
    // Flip the signature's first character: the last one carries padding bits a decoder may drop.
    const [body, sig = ""] = signState(PAYLOAD, SECRET).split(".");
    const flipped = (sig.startsWith("A") ? "B" : "A") + sig.slice(1);
    expect(verifyState(`${body}.${flipped}`, SECRET, NOW)).toBeNull();
  });

  it("rejects a state signed with another secret", () => {
    expect(verifyState(signState(PAYLOAD, "b".repeat(32)), SECRET, NOW)).toBeNull();
  });

  it("rejects an expired state, including at the exact expiry", () => {
    const state = signState(PAYLOAD, SECRET);
    expect(verifyState(state, SECRET, PAYLOAD.exp)).toBeNull();
    expect(verifyState(state, SECRET, PAYLOAD.exp + 1)).toBeNull();
  });

  it("rejects malformed states", () => {
    const sign = (body: string) =>
      `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
    const b64 = (s: string) => Buffer.from(s).toString("base64url");
    for (const state of [
      "",
      "nodot",
      ".",
      "a.b.c",
      `${signState(PAYLOAD, SECRET)}.extra`,
      sign(b64("not json")),
      sign(b64("null")),
      sign(b64(JSON.stringify({ e: PAYLOAD.exp, k: "x", u: "1" }))),
      sign(b64(JSON.stringify({ e: String(PAYLOAD.exp), k: "p", u: "1" }))),
      sign(b64(JSON.stringify({ e: PAYLOAD.exp, k: "p" }))),
    ]) {
      expect(verifyState(state, SECRET, NOW), state).toBeNull();
    }
  });
});
