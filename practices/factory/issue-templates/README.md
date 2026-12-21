# Issue Templates

[ai-toolkit](../../../README.md) / [Practices](../../README.md) / [Software Factory](../README.md)

Five GitHub issue forms that make an agent-ready requirement the default. Each
form turns the parts a builder needs into required fields, such as numbered
acceptance criteria, a verification line for each criterion, non-goals and the
evidence required at close. Every project copies the forms from this folder,
so all projects ask for the same things.

The forms answer a gap seen in practice. A review of 795 past tickets on one
project found that 313 had no acceptance criteria, and 196 linked tests to
criteria by text match only.

## The Five Types

| Type    | What it is                                                       | Closes when                                                                 | Form                       |
| ------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------- |
| Epic    | A result for a user or the business. It is not built directly.   | All child issues are closed and the value measure has been read on its date | [epic.yml](epic.yml)       |
| Feature | A capability a user can name and that can be released on its own | All child issues are closed                                                 | [feature.yml](feature.yml) |
| Story   | One buildable, user-visible slice of a feature                   | Every acceptance criterion has evidence                                     | [story.yml](story.yml)     |
| Task    | Technical work with no user-visible change                       | Every done-when line has evidence                                           | [task.yml](task.yml)       |
| Bug     | Behaviour that differs from an accepted criterion                | The broken criterion passes and a test guards it                            | [bug.yml](bug.yml)         |

[config.yml](config.yml) turns off the blank issue for people with read or
triage access, so they choose one of the five forms.

Use a story when a user would notice the change, and a task when no user
would. A bug names the criterion it breaks. If no criterion covers the
behaviour, the issue is a missing requirement, so write a story for it.

These rules shape every form:

- The value measure is on the epic only. One story rarely has a measurable
  business value, and asking for one on every story produces filler.
- Acceptance criteria are numbered (AC-1, AC-2) and never renumbered after
  work starts. Tests and evidence refer to the numbers, not to matching text.
- Every criterion has a verification line. A criterion that cannot be checked
  is rewritten.
- Every feature has a test plan: which test levels prove it, the evidence
  each produces and where it is stored, and what is not tested.
- The ready check is a set of boxes that are not required, so a box stays
  unticked while it is not true and the `needs-ready-check` label stays on
  the issue. It is self-declared for now, and
  a scripted check replaces it later.
- The forms name no client, product or person, so they can be public.

## Estimate on a Feature

A feature can carry its delivery estimate in four optional fields. Existing
features without them stay valid. The issue holds size and judgement only.
Hours per size and hourly rates belong to whoever turns an estimate into a
cost, and are never written on the issue.

GitHub writes each answered field as a level-three heading in the issue body,
with its value on the next line. A reader finds these headings, with these
values exactly:

| Heading                   | Allowed values                  |
| ------------------------- | ------------------------------- |
| `### Estimate Size`       | `XS`, `S`, `M`, `L`, `XL`       |
| `### Estimate Risk`       | `Low`, `Medium`, `High`         |
| `### Estimate Complexity` | `Low`, `Medium`, `High`         |
| `### Estimate Confidence` | `10`, `20`, … `100`, in percent |

All four fields are dropdowns, and GitHub writes an empty dropdown as `None`
(see GitHub's [issue-parser](https://github.com/github/issue-parser)). An
agent also writes `None` under an empty field (see
[ISSUES.md](../../../standards/ISSUES.md)). An older issue has no such
heading, and a text field left empty reads `_No response_`. A reader treats
`None`, `_No response_` and a missing heading as no estimate for that field. Estimate Risk is the risk to the
delivery, and is separate from the Risk Class field.

## Boards and Jira

- [Project Board](board.md): the five statuses and two dates every GitHub
  project board uses, the fact each is computed from, and the contract of
  the reconciler that computes them.
- [The Issue Forms in Jira](jira.md): the same types, fields, criteria and
  statuses in Jira.

## Adopting the Forms

For one repository, copy the six files into `.github/ISSUE_TEMPLATE/` of that
repository.

For every repository in a GitHub organisation, copy them into
`.github/ISSUE_TEMPLATE/` of the organisation's `.github` repository, which
must be public. GitHub then shows the forms in each repository of the
organisation, private ones included, that has no `.github/ISSUE_TEMPLATE/`
folder of its own. A repository with its own folder gets none of the
organisation's files, `config.yml` included. To make such a repository use the
shared forms, delete its own folder.

Then do three things in each repository, or once in the organisation:

1. Create the labels the forms set: `epic`, `feature`, `story`, `task`, `bug` and
   `needs-ready-check`. GitHub does not add a label that does not exist in the
   repository.
2. Define the issue types. Each form sets an issue type with the top-level
   `type` key: `Epic`, `Feature`, `Story`, `Task` and `Bug`. GitHub creates
   `Task`, `Bug` and `Feature` in a new organisation. Create `Epic` and `Story` in the
   organisation's settings, under Planning, Issue types. GitHub's
   documentation does not say what a form does with a type the organisation
   lacks, so define the types before you copy the forms, or remove the key.
3. Open the new issue page and check that five forms appear. A form with a
   YAML error does not appear in the list. Open the file on GitHub to see the
   parse error at the top.

An organisation can keep its own `contact_links` in `config.yml`, such as a
link to its security policy. Add them below `blank_issues_enabled: false`.

## Issues Created Through the API

An issue created through the API or with `gh issue create` does not pass
through a form. GitHub checks no required field, and adds no label or type.
An agent that creates issues must therefore be given the same field list.
Give it the form file for the type and tell it to write each field as a
heading in the issue body, in the order of the form.

## Changing the Forms

The forms are version 0.1. They are a starting point to use on real issues
and improve from evidence. The field set comes from early evidence on one
project and from the task packet idea, so expect fields to be removed as well
as added.

To propose a change, open an issue in this repository that names:

- The form and the field.
- The evidence, such as issues where the field was left as filler, or where a
  builder had to ask for something the form did not request.
- The proposed wording.

Projects copy the files, so a change here reaches a project only when the
project copies the files again.

## Known Limits

- The ready check is self-declared. A person can tick the boxes on a weak
  issue.
- The forms apply only to issues created in the GitHub web form.
- GitHub enforces a required field only in a public repository. In a private
  repository the field is marked as required, but an issue can be submitted
  with it empty.
- The field set has not been confirmed by scored data.
- Labels named in the forms must exist in the repository, or GitHub leaves
  them off the issue.
- GitHub hides a form whose `name` has 3 characters or fewer. This is why the
  bug form is named "Bug Report".

The GitHub documentation for issue forms was read on 11 December 2026. It
marks issue forms as a public preview, so the syntax may change. See
[Syntax for issue forms](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/syntax-for-issue-forms)
and
[Creating a default community health file](https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/creating-a-default-community-health-file).
