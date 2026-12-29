# Story: /decision confirmation flow for destructive commands

Issue: [#6](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/6).

As an admin running a destructive command, I want to see everything it will change before
anything happens, and to confirm it as a separate step, so that a wrong argument or a slip of the
finger can't delete a game, its teams and their channels.

- Every destructive command works the same way: preview first, then `/decision confirm` or
  `/decision cancel`.
- If the server changed between the preview and the confirm, the bot doesn't act on a preview that
  is out of date. It shows the new state and asks again.
- Confirming twice by accident runs the action once.
- Other admins can read in the log channel what was confirmed or cancelled, and by whom.
