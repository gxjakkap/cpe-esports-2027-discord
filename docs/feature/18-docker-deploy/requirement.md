# Requirement: Docker image, cloudflared compose, GitHub Actions

Scope: [#18](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/18). Design:
[Repository and tooling](../1-initial-design/init-design.md#repository-and-tooling),
[Environment](../1-initial-design/init-design.md#environment). Modelled on the deploy flow of
[FakeKase/cpesuwebsite](https://github.com/FakeKase/cpesuwebsite) (`staging.yml`, `release.yml`,
`docker-compose.coolify.yml`).

## Flow

| step                    | trigger                          | result                                                                                     |
| ----------------------- | -------------------------------- | ------------------------------------------------------------------------------------------ |
| CI                      | pull request, push to `main`     | `bun run check`, `bun run check-types`, `bun run test`                                     |
| Staging (`staging.yml`) | CI passed on a push to `main`    | build the image, push `:latest` and `:<commit sha>`, call the staging webhook              |
| Release (`release.yml`) | run by hand from the Actions tab | retag `:latest` as `:production` in the registry (no rebuild), call the production webhook |

- The image is `ghcr.io/gxjakkap/cpe-esports-2027-discord`.
- CI on a pull request never builds or deploys.
- Only one release runs at a time.
- Rollback: retag an older `:<commit sha>` as `:production` by hand and redeploy.

## Image

- Bun 1.4.4 with tini as PID 1, so `SIGTERM` reaches the bot on redeploy.
- Production dependencies only. `drizzle-kit` and the lint/test tools aren't in it.
- Starts with `bun run start`: regenerate the manifests, `deploy-if-changed`, then the bot. The bot
  applies migrations itself on start (see the note on the issue), so `drizzle/` ships in the image.
- `DISCORD_DB_PATH` points into a volume. `commands.hash` sits next to the database, so it survives
  redeploys and `deploy-if-changed` only redeploys commands when they changed.
- Build info (`COMMIT_SHA`, `COMMIT_MSG`, `BUILD_TRIGGERED_BY`, `BUILD_TIMESTAMP`) is baked in at
  build time for `/version`. A release keeps the build info of the staging build it promotes.
- `APP_ENV` is **not** baked in. Each deployment sets it in its own env.

## Compose (`compose.yaml`)

One file, used by both Coolify resources (staging and production):

- `bot`: the image at `${IMAGE_TAG:-latest}` (`production` on the production resource),
  `pull_policy: always`, `restart: unless-stopped`, the SQLite volume, and every env var from the
  table below. Required vars use `${VAR:?}`, so a missing one stops the deploy with its name.
- `cloudflared`: `tunnel --no-autoupdate --protocol http2 run` with `TUNNEL_TOKEN`. The tunnel's
  public hostname (the host of `PUBLIC_BASE_URL`) points at `http://bot:${HTTP_PORT}`; that mapping
  is set on the tunnel in Cloudflare, not in the file.
- No host ports.

Staging and production are separate bots: each has its own Discord application, guild, Entra
redirect URI, tunnel and volume.

## Env vars (documented in `README.md`)

| var                                                                 | required | notes                                            |
| ------------------------------------------------------------------- | -------- | ------------------------------------------------ |
| `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`            | yes      | per deployment                                   |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`         | yes      | redirect URI is `PUBLIC_BASE_URL/oauth/callback` |
| `PUBLIC_BASE_URL`, `OAUTH_STATE_SECRET`                             | yes      | secret is 32+ characters                         |
| `CLOUDFLARE_TUNNEL_TOKEN`                                           | yes      | compose only, passed to cloudflared              |
| `APP_ENV`                                                           | no       | `staging` (default) or `production`              |
| `HTTP_PORT`                                                         | no       | default `3000`                                   |
| `IMAGE_TAG`                                                         | no       | compose only; `latest` (default) or `production` |
| `DISCORD_DB_PATH`                                                   | no       | set by the image; override only outside Docker   |
| `COMMIT_SHA`, `COMMIT_MSG`, `BUILD_TRIGGERED_BY`, `BUILD_TIMESTAMP` | no       | baked in by the workflow                         |

Repository secrets: `COOLIFY_TOKEN`, `COOLIFY_STAGING_WEBHOOK`, `COOLIFY_PRODUCTION_WEBHOOK`.

## Errors

- CI fails → staging doesn't run.
- A webhook secret is missing or the webhook call fails → the workflow fails (`curl -f`). The image
  is already pushed, so the deploy can be retried from Coolify.
- A required env var is missing on the host → compose refuses to start and names it. An invalid one
  → the bot exits on start with t3-env's error.
- A failed migration → the bot exits on start; Coolify shows the crash loop.
