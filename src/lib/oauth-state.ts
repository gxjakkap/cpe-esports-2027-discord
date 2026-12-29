// The OAuth `state`: who is signing in, for which roster, until when. Pure (`node:crypto` only) so
// vitest under Node can import it. Plan: docs/feature/12-entra-sign-in/plan.md.
import { createHmac, timingSafeEqual } from "node:crypto";

export type RosterKind = "participant" | "staff";

export interface StatePayload {
  discordUserId: string;
  kind: RosterKind;
  /** Expiry, epoch milliseconds. */
  exp: number;
}

// Short keys keep the sign-in link short.
interface Wire {
  u: string;
  k: "p" | "s";
  e: number;
}

function hmac(data: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

export function signState(payload: StatePayload, secret: string): string {
  const wire: Wire = {
    e: payload.exp,
    k: payload.kind === "staff" ? "s" : "p",
    u: payload.discordUserId,
  };
  const body = Buffer.from(JSON.stringify(wire)).toString("base64url");
  return `${body}.${hmac(body, secret).toString("base64url")}`;
}

/** The payload, or `null` if the state is malformed, tampered with, or expired at `now`. */
export function verifyState(state: string, secret: string, now = Date.now()): StatePayload | null {
  const [body, sig, ...rest] = state.split(".");
  if (!body || !sig || rest.length > 0) {
    return null;
  }
  const given = Buffer.from(sig, "base64url");
  const expected = hmac(body, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  let wire: Partial<Wire>;
  try {
    wire = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (
    typeof wire?.u !== "string" ||
    (wire.k !== "p" && wire.k !== "s") ||
    typeof wire.e !== "number" ||
    wire.e <= now
  ) {
    return null;
  }
  return { discordUserId: wire.u, exp: wire.e, kind: wire.k === "s" ? "staff" : "participant" };
}
