import { createHash } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const TENANT = "11111111-2222-4333-8444-555555555555";
const OTHER_TENANT = "99999999-2222-4333-8444-555555555555";

vi.mock("kmutt-msft-graphapi-mapping", () => ({
  getMe: vi.fn(async () => ({ id: "67070501001", type: "student" })),
}));

let entra: typeof import("../lib/entra");
let getMe: ReturnType<typeof vi.fn>;

beforeAll(async () => {
  Object.assign(process.env, {
    DISCORD_CLIENT_ID: "c",
    DISCORD_GUILD_ID: "g",
    DISCORD_TOKEN: "t",
    ENTRA_CLIENT_ID: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    ENTRA_CLIENT_SECRET: "client-secret",
    ENTRA_TENANT_ID: TENANT,
    OAUTH_STATE_SECRET: "s".repeat(32),
    PUBLIC_BASE_URL: "https://verify.example.com/",
  });
  entra = await import("../lib/entra");
  getMe = vi.mocked((await import("kmutt-msft-graphapi-mapping")).getMe) as never;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function idToken(tid: string): string {
  return `h.${Buffer.from(JSON.stringify({ tid })).toString("base64url")}.sig`;
}

// Answers the token POST, recording what was sent.
function stubTokenEndpoint(tid = TENANT) {
  const sent: URLSearchParams[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: URLSearchParams }) => {
      sent.push(init.body);
      return Response.json({ access_token: "at", id_token: idToken(tid) });
    }),
  );
  return sent;
}

function stateOf(link: string): string {
  return new URL(link).searchParams.get("state") ?? "";
}

describe("entra sign-in", () => {
  it("gives a short /oauth/start link that redirects to the tenant's authorize URL", () => {
    const link = entra.createSignInUrl("123456789012345678", "participant");
    expect(link.startsWith("https://verify.example.com/oauth/start?state=")).toBe(true);
    expect(link.length).toBeLessThan(200);

    const auth = new URL(entra.authorizeUrl(stateOf(link)) ?? "");
    expect(auth.origin + auth.pathname).toBe(
      `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/authorize`,
    );
    expect(auth.searchParams.get("redirect_uri")).toBe("https://verify.example.com/oauth/callback");
    expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
    expect(auth.searchParams.get("state")).toBe(stateOf(link));
    // Not consumed: a second click works.
    expect(entra.authorizeUrl(stateOf(link))).not.toBeNull();
  });

  it("refuses unknown and expired states at /oauth/start", () => {
    expect(entra.authorizeUrl("nope.nope")).toBeNull();
    const link = entra.createSignInUrl("1", "staff", 0);
    expect(entra.authorizeUrl(stateOf(link), 10 * 60_000)).toBeNull();
  });

  it("completes once, sending the verifier that matches the challenge", async () => {
    const sent = stubTokenEndpoint();
    const state = stateOf(entra.createSignInUrl("123456789012345678", "staff"));
    const challenge = new URL(entra.authorizeUrl(state) ?? "").searchParams.get("code_challenge");

    const result = await entra.completeSignIn("the-code", state);
    expect(result).toEqual({
      discordUserId: "123456789012345678",
      kind: "staff",
      ok: true,
      user: { id: "67070501001", type: "student" },
    });
    const verifier = sent[0]?.get("code_verifier") ?? "";
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(challenge);
    expect(sent[0]?.get("code")).toBe("the-code");

    // Replaying the same state fails without calling Microsoft again.
    expect(await entra.completeSignIn("the-code", state)).toEqual({ ok: false, reason: "expired" });
    expect(entra.authorizeUrl(state)).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it("rejects a token from another tenant", async () => {
    stubTokenEndpoint(OTHER_TENANT);
    const state = stateOf(entra.createSignInUrl("1", "participant"));
    expect(await entra.completeSignIn("c", state)).toEqual({ ok: false, reason: "wrong-tenant" });
    expect(getMe).not.toHaveBeenCalled();
  });

  it("rejects an account with no student ID", async () => {
    stubTokenEndpoint();
    getMe.mockResolvedValueOnce({ id: null, type: "organization" });
    const state = stateOf(entra.createSignInUrl("1", "participant"));
    expect(await entra.completeSignIn("c", state)).toEqual({ ok: false, reason: "no-student-id" });
  });

  it("throws when the token exchange fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "invalid_grant" }, { status: 400 })),
    );
    const state = stateOf(entra.createSignInUrl("1", "participant"));
    await expect(entra.completeSignIn("c", state)).rejects.toThrow(/invalid_grant/);
  });
});
