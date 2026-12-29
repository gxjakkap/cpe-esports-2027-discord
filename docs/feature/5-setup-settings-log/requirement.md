# Requirement: /setup, typed /settings, action log, verify channel and prompt

Scope: [#5](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/5). Design:
[Base roles](../1-initial-design/init-design.md#base-roles),
[Logging](../1-initial-design/init-design.md#logging) and
[Onboarding > Prompt](../1-initial-design/init-design.md#prompt).

## Commands

All of them use `setDefaultMemberPermissions(Administrator)`, so members without Administrator never
see them. Replies are English and ephemeral unless `public` is set.

| command                             | behaviour                                                                 |
| ----------------------------------- | ------------------------------------------------------------------------- |
| `/setup participant? staff?`        | sets up the two base roles; see below                                     |
| `/settings set-channel key channel` | stores a text channel under one of the channel keys                       |
| `/settings get key public?`         | shows one key's value, or "not set"                                       |
| `/settings list public?`            | shows every key below, set or not                                         |
| `/settings clear key`               | removes a channel key; the feature reading it acts as if it was never set |
| `/verifyprompt`                     | posts the Thai prompt embed in `verifyChannel`                            |

`/sethoneypot` and `/removehoneypot` are removed: `/settings set-channel honeypotChannel` and
`/settings clear honeypotChannel` replace them.

## Keys

| key               | set by                  | read by                                             |
| ----------------- | ----------------------- | --------------------------------------------------- |
| `logChannel`      | `/settings set-channel` | the action log                                      |
| `honeypotChannel` | `/settings set-channel` | the honeypot                                        |
| `verifyChannel`   | `/settings set-channel` | verify-channel moderation, `/verifyprompt`          |
| `supportChannel`  | `/settings set-channel` | `/verifyprompt`; later, the "not in roster" message |
| `participantRole` | `/setup`                | onboarding (#13)                                    |
| `staffRole`       | `/setup`                | onboarding (#13)                                    |

`set-channel` and `clear` take only the four channel keys, as a fixed choice list. `get` and `list`
cover all six.

## `/setup`

For each of `Participant` and `Staff`, in this order:

1. If the option is given, store that role (**linked**).
2. Otherwise, if the stored role still exists in the guild, keep it (**kept**).
3. Otherwise create a role named `Participant` or `Staff`, with no permissions, and store it
   (**created**).

The reply lists each role and which of the three happened. Rejected, with nothing stored: the same
role for both options, `@everyone`, or a managed role (one owned by a bot or an integration). The
reply warns, without failing, when a role sits above the bot's highest role, because the bot can't
assign it.

## `/settings set-channel`

- Accepts text channels only.
- `honeypotChannel` must differ from every other channel key: setting the honeypot to the log,
  verify or support channel is rejected, and so is setting one of those to the current honeypot.
  Members post legitimately in verify and support, and a ban log in the honeypot would be read by
  the spammers it bans.
- The value is saved, then the reply warns about missing bot permissions in that channel:
  - `logChannel`: View Channel, Send Messages, Embed Links.
  - `honeypotChannel`: Ban Members, View Channel, Manage Messages (the warnings `/sethoneypot`
    gave).
  - `verifyChannel`: View Channel, Manage Messages, Send Messages, Embed Links.
  - `supportChannel`: none.

## Unset settings

A command that needs a missing setting fails with a message that names it and the command that
fixes it, for example: "`verifyChannel` isn't set. Run `/settings set-channel key:verifyChannel`."
Roles point to `/setup`.

## Action log

- A helper posts one short embed to `logChannel`. Later tickets call it for imports, verifications,
  links and unlinks, decisions and failed alumni attempts. In this ticket only the honeypot uses it.
- If `logChannel` is unset, missing, or the send fails, the action still goes ahead; the helper
  only writes a console warning. Nothing to tell an admin here, because logging isn't a command.
- The honeypot log embed is unchanged; it now goes to `logChannel`. The `honeypotLogChannel` key is
  no longer read.

## Verify channel

- A message in `verifyChannel` from a non-bot author without Administrator is deleted. A failed
  delete is logged to the console only.
- The honeypot check runs first, so a channel can't be both (the key rule above prevents it anyway).
- `/verifyprompt` posts a text-only Thai embed, with no buttons, telling participants to run
  `/verify` and staff to run `/verifystaff`. When `supportChannel` is set, the embed also points
  there for help. If `verifyChannel` is unset it fails as described above; if the channel was
  deleted or the bot can't post there, it says so and points to `/settings set-channel`. On success
  it replies "Prompt sent."

## Old databases

A `honeypotLogChannel` row left by #3 or #4 is ignored. After deploying this, run
`/settings set-channel logChannel` and `/settings set-channel honeypotChannel` again.

## Not in this ticket

- `/verify` and `/verifystaff` themselves (#13), and the "not in roster" message that names
  `supportChannel`.
- Logging calls from other features: each later ticket adds its own.

## Done when

- `bun run check`, `bun run check-types` and `bun run test` pass.
- Every command above is hidden from a member without Administrator.
- Running `/verifyprompt` or using the log with the setting unset gives the behaviour above.
- By hand in a test guild: `/setup` creates both roles, a rerun keeps them, and passing a role links
  it; a non-admin message in the verify channel is deleted; a honeypot ban is logged in
  `logChannel`.
