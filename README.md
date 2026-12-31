# CPE Esports 2027 Discord bot

The bot for the CPE Esports 2027 participant server. It onboards participants and on-duty staff by
student ID (KMUTT Microsoft sign-in, or an alumni secret), imports rosters from CSV, and manages
games, teams, departments, roles and nicknames. Its data lives in one SQLite file.

## Local development

Needs [Bun](https://bun.sh) 1.4.4.

```sh
bun install
cp .env.example .env   # then fill it in
bun run dev
```

Before committing: `bun run check`, `bun run check-types` and `bun run test`.

## Docs

- [`docs/deploying.md`](docs/deploying.md): environment variables, setup on Coolify and Cloudflare
  Tunnel, releasing and rollback.
- [`docs/data-importing.md`](docs/data-importing.md): the roster CSV format and what an import
  changes.
- [`docs/feature/1-initial-design/init-design.md`](docs/feature/1-initial-design/init-design.md): the
  design.
