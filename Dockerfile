# syntax=docker/dockerfile:1
FROM oven/bun:1.4.4
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# --ignore-scripts skips "prepare" (vp config): vp is a dev dependency.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

# Owned by bun so "bun run start" can write the generated manifests into src/.
COPY --chown=bun:bun scripts scripts
COPY --chown=bun:bun src src
# The bot applies these migrations on start (src/lib/db.ts).
COPY --chown=bun:bun drizzle drizzle

# Build info for /version. APP_ENV is set per deployment, not here.
ARG COMMIT_SHA=unknown
ARG COMMIT_MSG=unknown
ARG BUILD_TRIGGERED_BY=unknown
ARG BUILD_TIMESTAMP=unknown
ENV COMMIT_SHA=$COMMIT_SHA \
  COMMIT_MSG=$COMMIT_MSG \
  BUILD_TRIGGERED_BY=$BUILD_TRIGGERED_BY \
  BUILD_TIMESTAMP=$BUILD_TIMESTAMP \
  NODE_ENV=production \
  DISCORD_DB_PATH=/app/data/discord.sqlite

# The SQLite file and commands.hash live here.
RUN mkdir /app/data && chown bun:bun /app/data
VOLUME ["/app/data"]

USER bun
ENTRYPOINT ["tini", "-g", "--"]
CMD ["bun", "run", "start"]
