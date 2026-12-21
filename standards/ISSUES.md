# Issues

## Write Every Issue in the Shape of Its Form

**WHEN** you create a GitHub issue with `gh`, the API or a connector, write it as the matching
[issue form](../practices/factory/issue-templates/README.md) would, because
nothing else checks its fields.

1. **Pick the type.** Epic for a result to measure, feature for a capability
   a user can name and that can be released on its own, story for a change a user
   would notice, task for work no user would notice, bug for behaviour that
   breaks an agreed criterion. With no such criterion it is a story.
2. **Write each field of that form as a `###` heading**, in the form's order
   and with its labels. Fill each required field. Write "None" under an
   empty optional field.
3. **Number criteria and never renumber them.** A story's criteria are AC-1,
   AC-2, each with Given, When, Then and a verification line. A task's are
   D-1, D-2. Refer to them as `#123 AC-2`.
4. **Set the title prefix, label, type and parent**, as in
   `gh issue create --title "[Story] …" --label story --label needs-ready-check --type Story --parent 42`.
   A feature's parent is its epic, and a story's its feature. Leave out
   `--type` where the organisation has no such type, and say so.
5. **Give it a milestone and its dependencies** with `--milestone` and
   `--blocked-by`, or say why it has no milestone. Never type a date or move
   a card to Done or Released, because the
   [project board](../practices/factory/issue-templates/board.md) computes
   them.
6. **Add an estimate to a feature when one is known**, under the headings
   `### Estimate Size` (XS, S, M, L or XL), `### Estimate Risk`,
   `### Estimate Complexity` (Low, Medium or High) and
   `### Estimate Confidence` (10 to 100 in steps of 10). Write no hours or
   rates. With no estimate, write "None" under each, as for any empty
   optional field.
7. **Leave the ready check unticked** while anything is open, and list it
   under Open Questions with who decides.

A repository's own `.github/ISSUE_TEMPLATE/` forms win.
