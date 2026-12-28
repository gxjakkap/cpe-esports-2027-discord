# Feature docs

Each ticket (one GitHub issue) gets its own folder, written while you work on it:

```
docs/feature/<issue-number>-<hyphenated-feature-name>/
  story.md        why: the intent, from the user's or stakeholder's point of view
  requirement.md  what: how the feature behaves, in user terms, including edge cases and errors
  plan.md         how: implementation details (modules, data, commands, order of work)
```

Example: `docs/feature/12-csv-import/`.

- `1-initial-design/init-design.md` is the design for the whole bot. A ticket's docs narrow it down to that
  ticket. If a ticket changes a design decision, update `1-initial-design/init-design.md` too.
- Write each file in plain Markdown, kept as short as the ticket allows: short sections, bullet points
  and tables. It should be easy for a person to read and easy for an agent to work from. Leave out
  anything already stated in the issue or the design doc; link to it instead.
- When working on issue/ticket/feature, **ALWAYS** write feature docs then wait for approval from user first before proceding with implementation.
- Use text only: no images, diagrams or other visuals.
- Write `story.md` and `requirement.md` before you start coding. Keep `plan.md` in step with what you
  actually build.
