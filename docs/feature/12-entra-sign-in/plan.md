# Plan: KMUTT Entra sign-in callback server

## Order of work

1. **Env.** Add the six variables to `src/env.ts` (`ENTRA_TENANT_ID` and `ENTRA_CLIENT_ID` as UUIDs,
   `PUBLIC_BASE_URL` as a URL, `OAUTH_STATE_SECRET` min 32, `HTTP_PORT` coerced number, default 3000)
   and to `.env.example`.
2. **State** — `src/lib/oauth-state.ts`, pure (`node:crypto` only), so vitest can import it.
   - `signState({ discordUserId, kind, exp }, secret)` → `base64url(json).base64url(hmac)`.
   - `verifyState(state, secret, now)` → the payload, or `null` if malformed, tampered or expired.
   - Test: `src/__test__/oauth-state.test.ts`.
3. **Entra client** — `src/lib/entra.ts`. Add the `kmutt-msft-graphapi-mapping` dependency.
   - `createSignInUrl(discordUserId, kind)`: random verifier (32 bytes, base64url), S256 challenge,
     signed state with `exp` = now + 10 min. Stores `state → { verifier, exp }` in a `Map`, pruning
     expired entries on each insert. Returns `{PUBLIC_BASE_URL}/oauth/start?state=…` (about 150
     characters).
   - `authorizeUrl(state)`: verify the state and check that it's still pending, then return the
     Microsoft URL for `login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize` with
     `response_type=code`, `scope=openid User.Read`, `prompt=select_account` and the PKCE fields, or
     `null`. It doesn't consume the entry, so clicking the link twice works.
   - `completeSignIn(code, state)`: verify the state, take and delete the verifier, POST the code to
     the tenant's token endpoint (client secret plus `code_verifier`), read `tid` from the `id_token`
     payload, compare it with `ENTRA_TENANT_ID`, then `getMe(access_token)`. Returns the
     `KmuttUser` or a failure reason from the result table.
4. **Server** — `src/lib/oauth-server.ts`.
   - `handle(req, onSignIn)` does the routing, so vitest can test it without Bun.
     `startOAuthServer(onSignIn)` serves it with `Bun.serve` on `HTTP_PORT`. Two routes:
     - `GET /oauth/start`: 302 to `authorizeUrl(state)`, or the expired page.
     - `GET /oauth/callback`: handles `error=` from Microsoft, then `completeSignIn`, then
       `onSignIn`, and renders the Thai page with the text HTML-escaped.
   - `onSignIn: ({ discordUserId, kind, user }) => Promise<{ ok: boolean; message: string }>`. #13
     provides the real one.
5. **Wire up.** `src/index.ts` starts the server with `stubOnSignIn`, which logs and shows the
   received student ID.

## Choices

- **No MSAL.** Two `fetch` calls cover the code exchange. The mapping package does the Graph call.
- **`tid` from the `id_token`** without verifying its signature: it comes straight from the token
  endpoint over TLS (OIDC Core 3.1.3.7). The `openid` scope is requested only for this.
- **Redirect through `/oauth/start`.** Discord link buttons allow 512 characters, and the full
  authorize URL is about 490 even with a short `PUBLIC_BASE_URL`. The bot's own short link keeps the
  button well under the limit, whatever host we deploy on.
- **Kind** is stored as `p`/`s` in the state to keep it short.

## Registering the Entra app (KMUTT tenant)

1. Entra admin center → App registrations → New registration. Supported account types: this
   organisational directory only.
2. Platform **Web**. Redirect URIs: `https://<public host>/oauth/callback` for each deployment, and
   `http://localhost:3000/oauth/callback` for local testing.
3. Certificates & secrets → new client secret → `ENTRA_CLIENT_SECRET`. Note its expiry date.
4. API permissions: Microsoft Graph, delegated `User.Read` and `openid`. If user consent is turned off
   in the tenant, a tenant admin has to grant consent.
5. Copy the Directory (tenant) ID → `ENTRA_TENANT_ID` and the Application (client) ID →
   `ENTRA_CLIENT_ID`.

## Checks

- `bun run check`, `bun run check-types`, `bun run test`. Besides the state test,
  `entra.test.ts` covers PKCE pairing, one-time use, tenant and expiry checks with `fetch` and `getMe`
  mocked, and `oauth-server.test.ts` covers every result page and the escaping.
- By hand: set `PUBLIC_BASE_URL=http://localhost:3000`, run
  `bun run src/lib/oauth-server.ts`. Its `import.meta.main` block starts the server with the stub
  and prints a sign-in URL for a fake Discord user. Open it, sign in with a KMUTT account, and check
  that the page shows your student ID. Then open the same callback URL again and check that it says
  the link has expired.
- Done on 2026-12-29 with a dev app in the KMUTT tenant, served through Tailscale: a current student
  account returned its student ID (`type: student`), and the used link then showed the expired page.
  Production gets its own app registration.
