# Plan: Docker image, cloudflared compose, GitHub Actions

## Order of work

One commit per step.

1. **Image** — `Dockerfile` and `.dockerignore` at the repo root.
   - `FROM oven/bun:1.4.4`, `apt-get install tini ca-certificates`, `WORKDIR /app`.
   - `COPY package.json bun.lock`, then
     `bun install --frozen-lockfile --production --ignore-scripts`. `--ignore-scripts` skips
     `prepare` (`vp config`), since `vp` isn't installed without dev dependencies.
   - `COPY --chown=bun:bun` `scripts/`, `src/` and `drizzle/`, so `bun run generate` can write the
     manifests at start as the `bun` user.
   - `ARG`/`ENV` for the four build-info vars. `ENV NODE_ENV=production`,
     `DISCORD_DB_PATH=/app/data/discord.sqlite`. `mkdir /app/data` owned by `bun`, `VOLUME /app/data`.
   - `USER bun`, `ENTRYPOINT ["tini", "-g", "--"]`, `CMD ["bun", "run", "start"]`.
   - `.dockerignore`: `node_modules`, `.git`, `.env*` (but `!.env.example`), `data`, `src/__test__`,
     `src/*.manifest.ts`, `.claude`, `docs`.
   - Check: `docker build .`, then run it with a dummy env and confirm it gets as far as the Discord
     login (migrations applied, manifests generated, as the `bun` user).
2. **Compose** — `compose.yaml` with `bot` and `cloudflared`, as in the requirement. Named volume
   `data` mounted at `/app/data`. Check: `docker compose config --quiet` with the required vars set.
3. **CI** — `.github/workflows/ci.yml`: on `pull_request` and push to `main`. `oven-sh/setup-bun`
   1.4.4, `bun install --frozen-lockfile`, then `bun run check`, `bun run check-types`,
   `bun run test`. `bun install` runs `prepare` here, which is fine with dev dependencies.
4. **Staging and release** — `.github/workflows/staging.yml` and `release.yml`, following
   cpesuwebsite.
   - `staging.yml`: `workflow_run` on CI `completed`, branch `main`, guarded by
     `conclusion == 'success' && event == 'push'`, `concurrency: staging`. Checks out
     `workflow_run.head_sha`. Build args: `head_sha`, `actor.login`, the commit's subject line
     (`git log -1 --format=%s`, since build-args split on newlines) and a UTC timestamp. Labels the
     image with `org.opencontainers.image.source`. Pushes `:latest` and `:<sha>` with the GHA cache,
     then
     `curl -fsS -X POST -H "Authorization: Bearer $COOLIFY_TOKEN" "$COOLIFY_STAGING_WEBHOOK"`.
   - `release.yml`: `workflow_dispatch`, `concurrency: production`,
     `docker buildx imagetools create -t …:production …:latest`, then the production webhook.
   - Check: `actionlint` (the `rhysd/actionlint` image, shellcheck included) on all three workflows.
5. **README** — new `README.md`: what the bot is (one paragraph), local dev (`bun install`,
   `.env`, `bun run dev`), the env table from the requirement, and deploying: the three workflows,
   the repository secrets, the two Coolify resources (`IMAGE_TAG`, `APP_ENV`, tunnel hostname →
   `http://bot:3000`), making the GHCR package public or giving Coolify registry credentials, and
   rollback.
6. **Docs** — the deploy bullet in `init-design.md` (staging on every `main` push, manual release,
   one compose file) and this plan.

## Choices

- **One image, retagged for production.** Production runs the bytes staging ran; a rebuild could
  pull different dependencies or base layers.
- **`APP_ENV` and `IMAGE_TAG` at runtime.** Both Coolify resources share `compose.yaml`; only their
  env differs.
- **No healthcheck.** The callback server has no health route, and the only failure that matters
  (the bot can't start) already shows as a crash loop. Add a `/healthz` route if Coolify's rolling
  deploys need one.
- **No Docker build in CI.** Staging builds the image right after CI on `main`, and a broken
  Dockerfile fails there before anything is deployed. Add a build step to CI if Dockerfile changes
  start breaking staging.
- **Manifests generated at start, not at build.** `bun run start` already does it and the issue note
  asks for `bun run start`, so the image keeps one entry point.
