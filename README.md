# CPE Esports 2027 Discord bot

The bot for the CPE Esports 2027 participant server. It onboards participants and on-duty staff by
student ID (KMUTT Microsoft sign-in, or an alumni secret), imports rosters from CSV, and manages
games, teams, departments, roles and nicknames. Its data lives in one SQLite file.

The design is in [`docs/feature/1-initial-design/init-design.md`](docs/feature/1-initial-design/init-design.md).

## Local development

Needs [Bun](https://bun.sh) 1.4.4.

```sh
bun install
cp .env.example .env   # then fill it in
bun run dev
```

Before committing: `bun run check`, `bun run check-types` and `bun run test`.

## Environment

| Variable                  | Required | Notes                                                                                    |
| ------------------------- | -------- | ---------------------------------------------------------------------------------------- |
| `DISCORD_TOKEN`           | yes      | Bot token.                                                                               |
| `DISCORD_CLIENT_ID`       | yes      | The Discord application's ID.                                                            |
| `DISCORD_GUILD_ID`        | yes      | The participant server. Commands are deployed here only.                                 |
| `ENTRA_TENANT_ID`         | yes      | The KMUTT tenant ID (a UUID).                                                            |
| `ENTRA_CLIENT_ID`         | yes      | The Entra app's client ID (a UUID).                                                      |
| `ENTRA_CLIENT_SECRET`     | yes      | The Entra app's client secret.                                                           |
| `PUBLIC_BASE_URL`         | yes      | Where members reach the bot. The Entra redirect URI is `PUBLIC_BASE_URL/oauth/callback`. |
| `OAUTH_STATE_SECRET`      | yes      | At least 32 characters, e.g. `openssl rand -base64 32`.                                  |
| `APP_ENV`                 | no       | `staging` (default) or `production`.                                                     |
| `HTTP_PORT`               | no       | Port of the sign-in callback server. Default `3000`.                                     |
| `DISCORD_DB_PATH`         | no       | SQLite file. Default `data/discord.sqlite`; the image sets `/app/data/discord.sqlite`.   |
| `CLOUDFLARE_TUNNEL_TOKEN` | compose  | Token of the Cloudflare Tunnel for this deployment.                                      |
| `IMAGE_TAG`               | compose  | Image tag to run: `latest` (default, staging) or `production`.                           |

`COMMIT_SHA`, `COMMIT_MSG`, `BUILD_TRIGGERED_BY` and `BUILD_TIMESTAMP` are baked into the image by
the staging workflow and shown by `/version`. Leave them unset.

## Deploying

The image is `ghcr.io/gxjakkap/cpe-esports-2027-discord`. It runs as the `bun` user under tini,
applies database migrations on start, and redeploys slash commands only when they changed. The
SQLite file and the command hash live in the `/app/data` volume.

| Workflow  | Runs when                     | Does                                                                      |
| --------- | ----------------------------- | ------------------------------------------------------------------------- |
| `CI`      | pull request, push to `main`  | check, type check, tests                                                  |
| `Staging` | CI passed on a push to `main` | builds the image, pushes `:latest` and `:<commit sha>`, redeploys staging |
| `Release` | by hand, from the Actions tab | retags `:latest` as `:production` (no rebuild), redeploys production      |

### Setup

1. **Repository secrets**: `COOLIFY_TOKEN`, `COOLIFY_STAGING_WEBHOOK` and
   `COOLIFY_PRODUCTION_WEBHOOK` (each resource's deploy webhook URL in Coolify).
2. **Image access**: after the first staging run, make the GHCR package public, or give Coolify
   registry credentials for `ghcr.io`.
3. **Two Coolify resources**, staging and production, both a Docker Compose resource on
   `compose.yaml`. Staging and production are separate bots, so each has its own Discord
   application, guild, Entra redirect URI, tunnel and volume. Set the env vars above on each;
   production sets `IMAGE_TAG=production` and `APP_ENV=production`.
4. **Tunnel**: in each tunnel's settings in Cloudflare, point the host of `PUBLIC_BASE_URL` at
   `http://bot:3000` (or the `HTTP_PORT` you set). No port is opened on the server.

### Rollback

Every staging build keeps its `:<commit sha>` tag. To roll production back, retag an earlier one
and redeploy production from Coolify:

```sh
docker buildx imagetools create -t ghcr.io/gxjakkap/cpe-esports-2027-discord:production \
  ghcr.io/gxjakkap/cpe-esports-2027-discord:<commit sha>
```

The database isn't rolled back. A migration already applied stays applied.
