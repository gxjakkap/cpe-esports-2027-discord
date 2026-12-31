# Deploying

How to run the bot on [Coolify](https://coolify.io) behind a
[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/),
with a staging and a production deployment. The design behind it is in
[`feature/18-docker-deploy/`](feature/18-docker-deploy/requirement.md).

## How it fits together

- Every push to `main` that passes CI builds the image, pushes it to
  `ghcr.io/gxjakkap/cpe-esports-2027-discord` as `:latest` and `:<commit sha>`, and calls the staging
  deploy webhook (`.github/workflows/staging.yml`).
- The **Release** workflow, run by hand, retags `:latest` as `:production` without rebuilding and
  calls the production deploy webhook (`.github/workflows/release.yml`).
- On Coolify, staging and production are two Docker Compose resources built from the same
  `compose.yaml`. They differ only in their env.
- Each resource runs two containers: `bot` and `cloudflared`. cloudflared connects out to
  Cloudflare and forwards the public hostname to `http://bot:3000`, so the server opens no port.
- The bot keeps its SQLite file and command hash in the `data` volume at `/app/data`. On start it
  applies pending migrations and redeploys slash commands only if they changed.

Staging and production are **separate bots**. Each needs its own Discord application, test or real
guild, Entra redirect URI, tunnel and hostname. Do every step below once per environment unless it
says otherwise.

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

## Before you start

- A server with Coolify v4 installed.
- A domain on Cloudflare, and access to Cloudflare Zero Trust for it.
- Admin access to this GitHub repository (for secrets and package settings).
- An app registration in the KMUTT Entra tenant, or someone who can make one.
- Pick a hostname per environment, for example `verify-staging.example.com` and
  `verify.example.com`. `PUBLIC_BASE_URL` is `https://<hostname>`.

## 1. Discord application

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an
   application. Copy its **Application ID** → `DISCORD_CLIENT_ID`.
2. **Bot** page: reset the token and copy it → `DISCORD_TOKEN`. Turn on the **Server Members** and
   **Message Content** privileged intents. The bot won't log in without them.
3. Invite the bot to the guild with the `bot` and `applications.commands` scopes and these
   permissions: Manage Roles, Manage Channels (team channels), Manage Nicknames, Ban Members
   (honeypot), Manage Messages, View Channels, Send Messages, Embed Links.
4. In the guild's role settings, drag the bot's role above every role it hands out (games, teams,
   departments, base roles). Discord refuses role and nickname changes on members ranked above it.
5. Copy the guild's ID (Developer Mode → right-click the server → Copy Server ID) →
   `DISCORD_GUILD_ID`.

## 2. Entra app (KMUTT sign-in)

Follow [Registering the Entra app](feature/12-entra-sign-in/plan.md#registering-the-entra-app-kmutt-tenant).
For this deployment:

- Add the redirect URI `https://<hostname>/oauth/callback`. Production may use its own app
  registration; staging and local testing can share one.
- Copy the tenant ID → `ENTRA_TENANT_ID`, the client ID → `ENTRA_CLIENT_ID` and a new client secret
  → `ENTRA_CLIENT_SECRET`. Put the secret's expiry date in a calendar: sign-in breaks the day it
  expires.

## 3. Cloudflare Tunnel

1. In Cloudflare Zero Trust, go to **Networks → Tunnels** (called **Connectors** in newer
   dashboards) and create a tunnel of type
   **Cloudflared**, named after the environment (`cpe-esports-bot-staging`).
2. On the install step, copy the token: the long string after `--token` in any of the install
   commands → `CLOUDFLARE_TUNNEL_TOKEN`. Don't run the install command; the `cloudflared` container
   in compose is the connector.
3. Add a **public hostname**: your hostname, service type **HTTP**, URL `bot:3000`. If you set
   `HTTP_PORT`, use that port instead. `bot` is the compose service name, which cloudflared resolves
   on the resource's Docker network.

The tunnel shows as down until the Coolify resource is running.

## 4. Coolify resource

1. Create a project (for example `cpe-esports-bot`). Coolify projects have environments: use
   `staging` and `production`.
2. In the environment, add a resource: **Public Repository** →
   `https://github.com/gxjakkap/cpe-esports-2027-discord`, branch `main`, build pack
   **Docker Compose**, base directory `/`, compose file `/compose.yaml`. Coolify reads the compose
   file from the repository; it pulls the image from GHCR and builds nothing.
3. Leave the domain fields of both services empty. Traffic comes in through the tunnel, not
   Coolify's proxy.
4. Turn off automatic deploys on push if the resource offers them. The GitHub workflows decide when
   to deploy, after CI has passed and the image exists.
5. **Environment Variables**: Coolify lists the variables `compose.yaml` uses. Set:

   | Variable                  | Staging                      | Production           |
   | ------------------------- | ---------------------------- | -------------------- |
   | `IMAGE_TAG`               | `latest` (or leave empty)    | `production`         |
   | `APP_ENV`                 | `staging` (or leave empty)   | `production`         |
   | `DISCORD_TOKEN`           | step 1                       | step 1               |
   | `DISCORD_CLIENT_ID`       | step 1                       | step 1               |
   | `DISCORD_GUILD_ID`        | step 1                       | step 1               |
   | `ENTRA_TENANT_ID`         | step 2                       | step 2               |
   | `ENTRA_CLIENT_ID`         | step 2                       | step 2               |
   | `ENTRA_CLIENT_SECRET`     | step 2                       | step 2               |
   | `PUBLIC_BASE_URL`         | `https://<staging hostname>` | `https://<hostname>` |
   | `OAUTH_STATE_SECRET`      | `openssl rand -base64 32`    | a different one      |
   | `CLOUDFLARE_TUNNEL_TOKEN` | step 3                       | step 3               |

   `HTTP_PORT` is optional (default `3000`). Leave `DISCORD_DB_PATH` and the build-info variables
   unset; the image sets them. See [Environment](#environment) for what each one does.

6. Open the resource's **Webhooks** page and copy the **Deploy Webhook** URL. You need it in step 5.

Once, for both environments: in **Keys & Tokens → API tokens**, create a token with the **deploy**
permission → `COOLIFY_TOKEN`.

## 5. GitHub

1. **Settings → Secrets and variables → Actions**, add repository secrets:

   | Secret                       | Value                                        |
   | ---------------------------- | -------------------------------------------- |
   | `COOLIFY_TOKEN`              | the Coolify API token                        |
   | `COOLIFY_STAGING_WEBHOOK`    | the staging resource's deploy webhook URL    |
   | `COOLIFY_PRODUCTION_WEBHOOK` | the production resource's deploy webhook URL |

2. Push or merge to `main`. When CI passes, the **Staging** workflow builds and pushes the image.
3. The first push creates the package `cpe-esports-2027-discord` under the owner's GitHub
   packages, and it starts **private**. Either make it public (package page → **Package settings →
   Change visibility**), or add a GHCR registry in Coolify with a GitHub token that has
   `read:packages`. Until then Coolify can't pull the image, and the first staging deploy fails.
4. If the first deploy failed on the pull, click **Deploy** on the staging resource in Coolify.

## 6. Check the deployment

- In the resource's logs, `bot` prints `OAuth server listening on port 3000`, then
  `[Ready] Logged in as <bot>`. On a fresh volume it also deploys the slash commands.
- The tunnel shows as **Healthy** in Cloudflare.
- `https://<hostname>/oauth/start` shows the bot's Thai "link expired" page. That proves the tunnel
  reaches the bot. A Cloudflare error page means it doesn't (see Troubleshooting).
- In Discord, `/version` shows the commit you pushed, and `/ping` answers.
- Run `/setup` in the guild to set the bot up.

## Releasing to production

1. Try the change on staging.
2. On GitHub, **Actions → Release → Run workflow**, on `main`. It retags the current `:latest` as
   `:production` and calls the production webhook.
3. Check production as in step 6.

Release promotes whatever `:latest` is when it runs. If a newer commit reached staging after you
tested, that commit is what ships. Wait for staging to settle before releasing.

## Rollback

Every staging build keeps its `:<commit sha>` tag. To roll production back, retag an earlier one,
then click **Deploy** on the production resource in Coolify:

```sh
docker buildx imagetools create -t ghcr.io/gxjakkap/cpe-esports-2027-discord:production \
  ghcr.io/gxjakkap/cpe-esports-2027-discord:<commit sha>
```

This needs `docker login ghcr.io` with a token that has `write:packages`. The database isn't rolled
back: a migration already applied stays applied, so check that the older code still runs on the
current schema first.

## Troubleshooting

| Symptom                                                                                   | Likely cause                                                                                                 |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Coolify refuses to deploy, naming a variable                                              | A required variable is empty on the resource.                                                                |
| `bot` exits on start with a list of invalid env vars                                      | A value is malformed: the Entra IDs must be UUIDs, `PUBLIC_BASE_URL` a URL, the state secret 32+ characters. |
| `bot` exits with `Used disallowed intents` or `Privileged intent provided is not enabled` | The privileged intents aren't on (step 1.2).                                                                 |
| `bot` exits during migration                                                              | A migration failed. Fix it in code; the old data is untouched.                                               |
| Pull fails with `denied` or `unauthorized`                                                | The GHCR package is private and Coolify has no registry credentials (step 5.3).                              |
| Cloudflare error 1033                                                                     | cloudflared isn't connected: check its logs and `CLOUDFLARE_TUNNEL_TOKEN`.                                   |
| Cloudflare error 502                                                                      | The tunnel is up but can't reach the bot: check the public hostname's URL is `bot:3000`.                     |
| Microsoft says the redirect URI doesn't match                                             | `https://<hostname>/oauth/callback` isn't on the Entra app (step 2).                                         |
| Commands missing in Discord                                                               | Wrong `DISCORD_GUILD_ID`, or the bot was invited without `applications.commands`.                            |
| Role or nickname changes fail                                                             | The bot's role is below the role or member it's changing (step 1.4).                                         |
| Staging workflow fails at **Deploy staging**                                              | A Coolify secret is missing or wrong. The image is pushed; deploy from Coolify by hand.                      |
