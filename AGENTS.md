# CPE Esports 2027 Discord bot

A Discord bot that runs the CPE Esports 2027 participant server. It onboards participants and on-duty
staff by student ID (KMUTT Entra sign-in, or an alumni secret), imports rosters from CSV, and manages
games, teams, departments, roles and nicknames. It is a single package based on the `apps/discord` app
of [bmhk-2026](https://github.com/beambeambeam/bmhk-2026), with no API server behind it. The bot owns
its data in SQLite.

- The settled design, and the reasons behind it, is in `docs/feature/1-initial-design/init-design.md`. Check it
  before you change behaviour. If a change departs from it, update it in the same change.
- Work happens one GitHub issue (a _ticket_) at a time. Before starting one, read
  `docs/feature/README.md` for how to document the ticket.
- Member-facing text is Thai. Admin command output is English.

## Code

- **Handlers** are discovered from disk: a default export in `src/events/`,
  `src/interactions/commands/`, `buttons/`, `modals/` or `select-menus/`, typed by `src/types.ts`.
  `bun run generate` writes the `src/*.manifest.ts` imports. Those files are generated and
  gitignored. `dev`, `start`, `check` and `check-types` regenerate them first.
- **customIds** of buttons, modals and select menus match by prefix, so give each handler a unique
  prefix.
- **Tests** run under Node, where `bun:sqlite` doesn't load. Keep database code out of the modules
  tests import: handlers load it with a lazy `await import(...)`, and database modules carry an
  `import.meta.main` self-check in place of a test.
- **Before committing**, run `bun run check`, `bun run check-types` and `bun run test`.

## Git

- **Atomic commits**: one logical change per commit, each leaving the tree working. A task that
  touches several concerns ends as several commits.
- **Commit messages** are Conventional Commits on one line: `<type>(<area>): <message>`. commitlint
  (`commitlint.config.js`) enforces this in the commit-msg hook and rejects any body or footer. The
  area is the feature module the change sits in (for example `verify`, `import`, `game`, `team`,
  `db`). Leave it out when the change spans several modules. Examples:
  `feat(import): validate rows before applying`, `docs: explain the decision flow`.
- **Branches** are named `<type>/<branch-name>`, using the type of the work, such as
  `feat/csv-import`.
- **When a hook fails**, fix the cause and commit again.
- **Merging**: a feature branch goes into `main` as a squash merge. The squashed commit's message,
  usually the pull request title, uses the same format.
