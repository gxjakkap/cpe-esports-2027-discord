# CPE Esports 2027 Discord bot

Discord bot for the CPE Esports 2027 participant server. Supports onboarding flow for participants and staff by
student ID (KMUTT Entra ID).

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
