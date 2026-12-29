# Story: Departments: `/department create`, `edit`, `delete`

Issue: [#9](https://github.com/gxjakkap/cpe-esports-2027-discord/issues/9).

As an admin, I want to manage the staff departments from inside Discord, so that each department has
a role staff get on onboarding, and so that I can mark which departments may not compete.

- The staff import matches rows by `department_slug`, and onboarding gives staff their department
  roles, so departments exist before either runs.
- Which departments are barred is still being discussed. Admins need to flip the flag and see who it
  now affects. The bot doesn't remove anyone; the admin decides what to do.
- A department can reuse a role that already exists in the server. The bot then never deletes or
  renames that role.
- Deleting a department is destructive, so the admin sees what it removes and confirms it first.
