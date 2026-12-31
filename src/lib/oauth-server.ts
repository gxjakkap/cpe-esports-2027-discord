// The HTTP side of the KMUTT sign-in: `/oauth/start` and `/oauth/callback`, with Thai result pages.
// Plan: docs/feature/12-entra-sign-in/plan.md.
import { env } from "../env.js";
import { authorizeUrl, completeSignIn, createSignInUrl } from "./entra.js";
import type { StudentUser } from "./entra.js";
import type { RosterKind } from "./oauth-state.js";

export interface SignIn {
  discordUserId: string;
  kind: RosterKind;
  user: StudentUser;
}

/** What the verify flow decided; `message` is Thai and shown on the result page. */
export interface SignInOutcome {
  ok: boolean;
  message: string;
}

export type OnSignIn = (signIn: SignIn) => Promise<SignInOutcome>;

const AGAIN = "กรุณากลับไปที่ Discord แล้วใช้คำสั่งเดิมอีกครั้ง";
const MESSAGES = {
  cancelled: `ยกเลิกการเข้าสู่ระบบแล้ว ${AGAIN}`,
  error: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง",
  expired: `ลิงก์นี้หมดอายุหรือถูกใช้ไปแล้ว ${AGAIN}`,
  "no-student-id": "บัญชีนี้ไม่มีรหัสนักศึกษา กรุณาติดต่อทีมงานในช่อง support",
  "wrong-tenant": "กรุณาเข้าสู่ระบบด้วยบัญชี KMUTT (@kmutt.ac.th)",
};

// For the manual check below: shows the student ID it received. The bot uses createOnSignIn (verify.ts).
export const stubOnSignIn: OnSignIn = async ({ discordUserId, kind, user }) => {
  console.log(`Entra sign-in: ${discordUserId} (${kind}) is ${user.id} [${user.type}]`);
  return { message: `ได้รับรหัสนักศึกษา ${user.id} แล้ว`, ok: true };
};

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ '"': "&quot;", "&": "&amp;", "'": "&#39;", "<": "&lt;", ">": "&gt;" })[c] ?? c,
  );
}

function page({ ok, message }: SignInOutcome, status = 200): Response {
  const title = ok ? "ยืนยันตัวตนสำเร็จ" : "ยืนยันตัวตนไม่สำเร็จ";
  const html = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · CPE Esports 2027</title>
<style>
body { font-family: system-ui, sans-serif; max-width: 32rem; margin: 15vh auto; padding: 0 1.5rem; line-height: 1.6; }
h1 { font-size: 1.5rem; color: ${ok ? "#1a7f37" : "#cf222e"}; }
</style>
</head>
<body>
<h1>${title}</h1>
<p>${escapeHtml(message)}</p>
<p>ปิดหน้านี้แล้วกลับไปที่ Discord ได้เลย</p>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "Content-Type": "text/html; charset=utf-8",
      // The callback URL carries the auth code.
      "Referrer-Policy": "no-referrer",
    },
    status,
  });
}

const fail = (message: string, status = 200) => page({ message, ok: false }, status);

export async function handle(req: Request, onSignIn: OnSignIn): Promise<Response> {
  const url = new URL(req.url);
  const q = url.searchParams;
  if (req.method !== "GET") {
    return new Response("Not found", { status: 404 });
  }

  if (url.pathname === "/oauth/start") {
    const target = authorizeUrl(q.get("state") ?? "");
    return target ? Response.redirect(target, 302) : fail(MESSAGES.expired, 400);
  }

  if (url.pathname === "/oauth/callback") {
    const error = q.get("error");
    if (error === "access_denied") {
      return fail(MESSAGES.cancelled);
    }
    if (error) {
      console.error(`Entra sign-in error: ${error} ${q.get("error_description") ?? ""}`);
      return fail(MESSAGES.error, 500);
    }
    const code = q.get("code");
    const state = q.get("state");
    if (!code || !state) {
      return fail(MESSAGES.expired, 400);
    }
    try {
      const result = await completeSignIn(code, state);
      if (!result.ok) {
        return fail(MESSAGES[result.reason], result.reason === "expired" ? 400 : 200);
      }
      return page(await onSignIn(result));
    } catch (err) {
      console.error("Entra sign-in failed:", err);
      return fail(MESSAGES.error, 500);
    }
  }

  return new Response("Not found", { status: 404 });
}

export function startOAuthServer(onSignIn: OnSignIn) {
  const server = Bun.serve({ fetch: (req) => handle(req, onSignIn), port: env.HTTP_PORT });
  console.log(`OAuth server listening on port ${server.port}`);
  return server;
}

// Manual check against the real tenant (needs the Entra env and a registered redirect URI):
// `bun run src/lib/oauth-server.ts`, then open the printed link and sign in with a KMUTT account.
if (import.meta.main) {
  startOAuthServer(stubOnSignIn);
  console.log(`Sign-in link: ${createSignInUrl("000000000000000000", "participant")}`);
}
