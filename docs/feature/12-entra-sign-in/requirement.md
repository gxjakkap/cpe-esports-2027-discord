# Requirement: KMUTT Entra sign-in callback server

Scope: [#12](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/12). Design:
[Onboarding > `/verify`](../1-initial-design/init-design.md#verify-participants).

## Behaviour

- The bot starts an HTTP server on `HTTP_PORT` when it starts. `PUBLIC_BASE_URL` is where members reach
  it (through cloudflared in production). The redirect URI is `{PUBLIC_BASE_URL}/oauth/callback`.
- The verify flows ask for a **sign-in URL** for a Discord user and a roster kind (`participant` or
  `staff`). It is a short link to the bot's own `{PUBLIC_BASE_URL}/oauth/start?state=…`, which
  redirects to the KMUTT Microsoft sign-in page. Discord link buttons allow 512 characters, too few
  for Microsoft's full sign-in URL. The link works for 10 minutes, until a sign-in completes with it.
- After sign-in, Microsoft sends the member back to the callback. The bot:
  1. checks the signed `state` (not tampered, not expired, not used before),
  2. exchanges the code for tokens with the PKCE verifier it kept in memory,
  3. checks that the token's tenant (`tid`) is KMUTT's,
  4. fetches the user with `getMe` from `kmutt-msft-graphapi-mapping` (`User.Read`),
  5. hands `{ discordUserId, kind, user }` to the verify callback, where `user` is the package's
     `KmuttUser` (`user.id` is the student ID),
  6. shows the Thai result the verify callback returns.
- No account type is filtered here. The roster match in #13 decides who gets in.
- Until #13 lands, the verify callback is a stub whose page shows the student ID it received.

## Result pages (Thai)

| case                                                      | page says (gist)                                            |
| --------------------------------------------------------- | ----------------------------------------------------------- |
| verify callback returned a result                         | that result (success, not in roster, already linked, …)     |
| member cancelled on Microsoft's page                      | sign-in was cancelled; run the command again in Discord     |
| `state` tampered, expired or already used, or bot restart | the link has expired; run the command again in Discord      |
| token from another tenant                                 | sign in with a KMUTT account                                |
| account has no student ID (`user.id` empty)               | this account has no student ID; contact the support channel |
| token exchange or Graph fails, or the callback throws     | something went wrong; try again (details go to the log)     |

The expired page can come from `/oauth/start` or from the callback. Any other path returns 404.

## Security

- `state` is HMAC-SHA256 signed with `OAUTH_STATE_SECRET` and carries the Discord user ID, the kind and
  the expiry. Signatures are compared in constant time.
- The PKCE verifier stays in memory, keyed by `state`, and is deleted on first use. A restart drops all
  pending sign-ins; members just run the command again.
- The client secret and tokens are never logged or shown.

## Environment

New: `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `PUBLIC_BASE_URL`,
`OAUTH_STATE_SECRET` (at least 32 characters), `HTTP_PORT` (default 3000). All required except
`HTTP_PORT`.

## Not in this ticket

- `/verify`, `/verifystaff`, the buttons, roster matching and linking (#13).
- The cloudflared sidecar and Docker port wiring (#18).

## Done when

- `bun run check`, `bun run check-types` and `bun run test` pass.
- State signing has unit tests: valid, tampered, expired, wrong secret, malformed.
- A real sign-in against the KMUTT tenant returns a student ID on the stub page. This settles the
  open item about `onPremisesSamAccountName` and `User.Read`.
