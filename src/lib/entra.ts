// KMUTT Entra sign-in: authorization code + PKCE against the single-tenant app.
// Plan: docs/feature/12-entra-sign-in/plan.md.
import { createHash, randomBytes } from "node:crypto";
import { getMe } from "kmutt-msft-graphapi-mapping";
import type { KmuttUser } from "kmutt-msft-graphapi-mapping";
import { env } from "../env.js";
import { signState, verifyState } from "./oauth-state.js";
import type { RosterKind } from "./oauth-state.js";

const TTL_MS = 10 * 60_000;

/** A KMUTT user whose `id` (the student ID) is known to be set. */
export type StudentUser = KmuttUser & { id: string };

export type SignInResult =
  | { ok: true; discordUserId: string; kind: RosterKind; user: StudentUser }
  | { ok: false; reason: "expired" | "wrong-tenant" | "no-student-id" };

// Pending sign-ins by state. In memory on purpose: a restart means the member runs the command again.
const pending = new Map<string, { verifier: string; exp: number }>();

function baseUrl(): string {
  return env.PUBLIC_BASE_URL.replace(/\/+$/, "");
}

export function redirectUri(): string {
  return `${baseUrl()}/oauth/callback`;
}

function authority(): string {
  return `https://login.microsoftonline.com/${env.ENTRA_TENANT_ID}/oauth2/v2.0`;
}

/** A short link to `/oauth/start`, valid for 10 minutes, until a sign-in completes with it. */
export function createSignInUrl(discordUserId: string, kind: RosterKind, now = Date.now()): string {
  // ponytail: O(n) prune per link; pending sign-ins stay in the hundreds.
  for (const [state, entry] of pending) {
    if (entry.exp <= now) {
      pending.delete(state);
    }
  }
  const exp = now + TTL_MS;
  const state = signState({ discordUserId, exp, kind }, env.OAUTH_STATE_SECRET);
  pending.set(state, { exp, verifier: randomBytes(32).toString("base64url") });
  return `${baseUrl()}/oauth/start?${new URLSearchParams({ state }).toString()}`;
}

/** Microsoft's sign-in URL for a pending state, or `null`. Doesn't consume it. */
export function authorizeUrl(state: string, now = Date.now()): string | null {
  const entry = pending.get(state);
  if (!entry || !verifyState(state, env.OAUTH_STATE_SECRET, now)) {
    return null;
  }
  const params = new URLSearchParams({
    client_id: env.ENTRA_CLIENT_ID,
    code_challenge: createHash("sha256").update(entry.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
    redirect_uri: redirectUri(),
    response_mode: "query",
    response_type: "code",
    scope: "openid User.Read",
    state,
  });
  return `${authority()}/authorize?${params.toString()}`;
}

/** Consumes the state. Throws if the token endpoint or Graph fails. */
export async function completeSignIn(
  code: string,
  state: string,
  now = Date.now(),
): Promise<SignInResult> {
  const entry = pending.get(state);
  pending.delete(state);
  const payload = verifyState(state, env.OAUTH_STATE_SECRET, now);
  if (!entry || !payload) {
    return { ok: false, reason: "expired" };
  }

  const res = await fetch(`${authority()}/token`, {
    body: new URLSearchParams({
      client_id: env.ENTRA_CLIENT_ID,
      client_secret: env.ENTRA_CLIENT_SECRET,
      code,
      code_verifier: entry.verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri(),
      scope: "openid User.Read",
    }),
    method: "POST",
  });
  const tokens = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    id_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !tokens.access_token || !tokens.id_token) {
    throw new Error(
      `Entra token exchange failed (${res.status}): ${tokens.error ?? "no tokens"} ${tokens.error_description ?? ""}`,
    );
  }

  // The id_token came straight from the token endpoint over TLS, so its signature isn't checked
  // (OIDC Core 3.1.3.7). It's requested only to read `tid`.
  const claims = JSON.parse(
    Buffer.from(tokens.id_token.split(".")[1] ?? "", "base64url").toString("utf8"),
  ) as { tid?: string };
  if (claims.tid?.toLowerCase() !== env.ENTRA_TENANT_ID.toLowerCase()) {
    return { ok: false, reason: "wrong-tenant" };
  }

  const user = await getMe(tokens.access_token);
  if (!user.id) {
    return { ok: false, reason: "no-student-id" };
  }
  return {
    discordUserId: payload.discordUserId,
    kind: payload.kind,
    ok: true,
    user: { ...user, id: user.id },
  };
}
