import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/entra", () => ({
  authorizeUrl: vi.fn((state: string) =>
    state === "good" ? "https://login.microsoftonline.com/t/oauth2/v2.0/authorize?x" : null,
  ),
  completeSignIn: vi.fn(async (code: string) => {
    if (code === "boom") {
      throw new Error("token exchange failed");
    }
    if (code === "other-tenant") {
      return { ok: false, reason: "wrong-tenant" };
    }
    return { discordUserId: "123", kind: "participant", ok: true, user: { id: "67070501001" } };
  }),
  createSignInUrl: vi.fn(),
}));
vi.mock("../env", () => ({ env: {} }));

const { handle } = await import("../lib/oauth-server");

const onSignIn = vi.fn(async () => ({ message: "<b>สำเร็จ</b> & ok", ok: true }));
const get = (path: string) => handle(new Request(`http://bot${path}`), onSignIn);

describe("oauth server", () => {
  it("redirects a pending state from /oauth/start to Microsoft", async () => {
    const res = await get("/oauth/start?state=good");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^https:\/\/login\.microsoftonline\.com\//);
  });

  it("shows the expired page for an unknown state at /oauth/start", async () => {
    const res = await get("/oauth/start?state=bad");
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("หมดอายุ");
  });

  it("hands a completed sign-in to the verify callback and escapes its message", async () => {
    const res = await get("/oauth/callback?code=c&state=s");
    expect(onSignIn).toHaveBeenCalledWith({
      discordUserId: "123",
      kind: "participant",
      ok: true,
      user: { id: "67070501001" },
    });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain("&lt;b&gt;สำเร็จ&lt;/b&gt; &amp; ok");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("maps failures to Thai pages without calling the verify callback", async () => {
    const cases: [string, number, string][] = [
      ["/oauth/callback?error=access_denied&state=s", 200, "ยกเลิก"],
      ["/oauth/callback?error=server_error", 500, "ข้อผิดพลาด"],
      ["/oauth/callback?state=s", 400, "หมดอายุ"],
      ["/oauth/callback?code=other-tenant&state=s", 200, "KMUTT"],
      ["/oauth/callback?code=boom&state=s", 500, "ข้อผิดพลาด"],
    ];
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [path, status, text] of cases) {
      const res = await get(path);
      expect(res.status, path).toBe(status);
      expect(await res.text(), path).toContain(text);
    }
    expect(onSignIn).not.toHaveBeenCalled();
  });

  it("404s anything else", async () => {
    expect((await get("/")).status).toBe(404);
    expect((await get("/oauth/other")).status).toBe(404);
  });
});
