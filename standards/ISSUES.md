# Issues

## Write Every Issue in the Shape of Its Form

**WHEN** you create a GitHub issue with `gh issue create`, the API or a
connector, write it as the matching
[issue form](../practices/factory/issue-templates/README.md) would. An issue
made this way skips the form, so nothing else checks its fields.

1. **Pick the type.** Epic for a result to measure, feature for a capability
   a user can name and that can be released on its own, story for a change a user
   would notice, task for work no user would notice, bug for behaviour that
   breaks an agreed criterion. If no criterion covers the behaviour, it is a
   story, not a bug.
2. **Write each field of that form as a `###` heading**, in the form's order,
   with the form's own labels. Fill a required field with real content. Write
   "None" under an optional field that has nothing, never filler.
3. **Number criteria and never renumber them.** A story's criteria are AC-1,
   AC-2, each with Given, When, Then and a verification line. A task's are
   D-1, D-2. Tests, commits and pull requests refer to them as `#123 AC-2`.
4. **Set the title prefix, label, type and parent.** For example
   `gh issue create --title "[Story] …" --label story --label needs-ready-check --type Story --parent 42`.
   A feature's parent is its epic, and a story's parent is its feature. Leave out `--type` where the organisation
   has no such type, and say so.
5. **Leave the ready check unticked** when anything is still open, and list
   it under Open Questions with the person who decides.

Where the repository has its own `.github/ISSUE_TEMPLATE/` forms, follow
those instead, in the same way.
