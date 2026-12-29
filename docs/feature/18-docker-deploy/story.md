# Story: Docker image, cloudflared compose, GitHub Actions

Issue: [#18](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/18).

As the maintainer, I want every merge to `main` to reach a staging bot without me touching the
server, so that I can try a change in a real guild before members see it.

As the maintainer, I want to promote the exact image I tried on staging to production with one
click, so that production never runs a build nobody tested.

As the maintainer, I want the bot's SQLite file to survive redeploys and the OAuth callback to be
reachable without opening ports, so that a redeploy loses no data and the server stays closed.

- A pull request shows a failed check when `vp check`, the type check or the tests fail.
- Nothing reaches staging unless CI passed on that `main` commit.
- Staging and production run the same image. Only their env differs.
- A bad production release can be rolled back to an earlier image.
