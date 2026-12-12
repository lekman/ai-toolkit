# The Issue Forms in Jira

[ai-toolkit](../../../README.md) / [Practices](../../README.md) / [Software Factory](../README.md) / [Issue Templates](README.md)

The five [issue forms](README.md) describe what a builder needs, whatever
tool holds the issue. This page sets the same fields, criteria and statuses
in Jira, so a project in Jira asks for the same things as a project on
GitHub. Atlassian now calls an issue a "work item" and an issue type a "work
type"; this page keeps the older names, which most people still use.

## Types and Hierarchy

Jira Cloud has three hierarchy levels by default. Level 1 holds epics, level
0 holds standard work types such as Story, Task and Bug, and level -1 holds
sub-tasks. Premium and Enterprise plans can add levels above level 1.

| Form    | Jira work type | Level                                              | Parent                                       |
| ------- | -------------- | -------------------------------------------------- | -------------------------------------------- |
| Epic    | Epic           | 1, or a custom Epic at 2 (see below)               | None                                         |
| Feature | Feature        | 1, the built-in Epic renamed (see below)           | The epic                                     |
| Story   | Story          | 0                                                  | The feature                                  |
| Task    | Task           | 0, or Sub-task (-1) when it is one card of a story | The story, or the epic for work no user sees |
| Bug     | Bug            | 0                                                  | The epic; linked to its story (see below)    |

The built-in Epic work type stays at level 1, even when it is renamed. On
Premium and Enterprise, rename the built-in Epic to Feature, create a custom
work type named Epic, and put it at level 2. Every form then has its own
level.

Jira allows no parent between two work types on the same level, so a bug
cannot have its story as parent. Link the bug to the story with an issue
link, such as "is caused by", and name the criterion in Broken Criterion.

On Free and Standard, Jira has no level for a feature between an epic and a
story. Two choices work:

- **Feature as the epic.** Use the Epic work type for features, and keep the
  form's epic, with its measures, as a page or a label on its features. This
  keeps every story one level below its feature.
- **Feature as a label or a component.** Keep the form's epic as Epic and
  mark each story with its feature. The feature then has no fields of its
  own, so its outcome, test plan and risk class live on a page.

Pick one per Jira site and write it down. Changing the hierarchy later
breaks the parent links of existing work items, and Atlassian says the
change cannot be undone.

A task card that is one pull request for a story is a Sub-task of that
story. A task that no user would notice and that belongs to no story is a
Task under its epic.

## Fields

Each form field becomes a Jira field. A field that Jira already has keeps
its Jira name. The others are custom fields, and the order below is the
order on the screen. A field marked required is required on the create
screen.

### Epic

| Field               | Required | Jira field                                       |
| ------------------- | -------- | ------------------------------------------------ |
| Outcome             | Yes      | Description, first section                       |
| Value Measure       | Yes      | Paragraph field: measure, today, target, read on |
| Adoption Measure    | Yes      | Paragraph field: measure, target, read on        |
| Scope and Non-Goals | Yes      | Paragraph field                                  |
| Context             | No       | Description, second section                      |
| Risk Class          | Yes      | Select list: Low, Medium, High                   |
| Risk Basis          | No       | Short text                                       |
| Open Questions      | No       | Paragraph field                                  |
| Ready Check         | No       | Checkboxes                                       |

### Feature

| Field                            | Required | Jira field                  |
| -------------------------------- | -------- | --------------------------- |
| Parent Epic                      | Yes      | Parent                      |
| Outcome                          | Yes      | Description, first section  |
| Contribution to the Epic Measure | Yes      | Paragraph field             |
| Non-Goals                        | Yes      | Paragraph field             |
| Release on Its Own               | Yes      | Paragraph field             |
| Test Plan                        | Yes      | Paragraph field (see below) |
| Risk Class                       | Yes      | Select list                 |
| Risk Basis                       | No       | Short text                  |
| Open Questions                   | No       | Paragraph field             |
| Ready Check                      | No       | Checkboxes                  |

### Story

| Field                      | Required | Jira field                              |
| -------------------------- | -------- | --------------------------------------- |
| Parent Feature             | Yes      | Parent, or the feature label            |
| Result                     | Yes      | Description, first section              |
| Acceptance Criteria        | Yes      | Paragraph field (see below)             |
| Verification               | Yes      | Paragraph field, one line per criterion |
| Non-Goals                  | Yes      | Paragraph field                         |
| Context                    | No       | Description, second section             |
| Risk Class                 | Yes      | Select list                             |
| Risk Basis                 | No       | Short text                              |
| Evidence Required at Close | Yes      | Paragraph field                         |
| Permissions and Limits     | No       | Paragraph field                         |
| Stop Conditions            | No       | Paragraph field                         |
| Rollback                   | No       | Paragraph field                         |
| Open Questions             | No       | Paragraph field                         |
| Ready Check                | No       | Checkboxes                              |

### Task

| Field                      | Required | Jira field                         |
| -------------------------- | -------- | ---------------------------------- |
| Parent                     | No       | Parent                             |
| Purpose                    | Yes      | Description                        |
| Done When                  | Yes      | Paragraph field, numbered D-1, D-2 |
| Verification               | Yes      | Paragraph field, one line per D-n  |
| Permissions and Limits     | Yes      | Paragraph field                    |
| Risk Class                 | Yes      | Select list                        |
| Evidence Required at Close | Yes      | Paragraph field                    |
| Rollback                   | No       | Paragraph field                    |
| Ready Check                | No       | Checkboxes                         |

### Bug

| Field                      | Required | Jira field                                                   |
| -------------------------- | -------- | ------------------------------------------------------------ |
| Steps to Reproduce         | Yes      | Description                                                  |
| Expected                   | Yes      | Paragraph field                                              |
| Actual                     | Yes      | Paragraph field                                              |
| Broken Criterion           | Yes      | Short text, such as `PROJ-123 AC-2`, and a link to the story |
| Where It Was Seen          | Yes      | Environment                                                  |
| Severity                   | Yes      | Priority, or a select list                                   |
| Evidence Required at Close | Yes      | Paragraph field                                              |

## Criteria and Test Tags

A story's criteria are numbered AC-1, AC-2 and never renumbered once work
starts. Each has Given, When and Then on their own lines, and the
Verification field has one line per criterion that says the test level and
where the test runs:

```text
AC-1
Given an administrator on the Users page
When they withdraw a person's invitation
Then that person's next request is refused

AC-1: integration. A test against the API on the sample store.
```

A test names the criterion it proves by the work item key and the number,
such as `@AC-PROJ-123-1` in a Gherkin tag or in the test's name. Tooling
reads the tag to link a test result to its criterion, so the key must be the
work item's own key.

## Test Plan

A feature's test plan says, for each test level that proves it, what the
level proves, what evidence a run produces and where that is stored. It ends
with what is not tested and why:

```text
| Level       | Proves                  | Evidence   | Stored in            |
| unit        | S-1 AC-1 and AC-2       | JUnit XML  | test-results/junit/  |
| integration | S-1 AC-3, S-2 AC-1      | test log   | the CI run's files   |
Not tested: a real provider sign-in in CI, because it needs a live account.
```

## Risk Class

Every type but the bug has a Risk Class: Low, Medium or High, set by the
rule in [Verification and Risk](../verification-and-risk.md). A feature takes
the highest class of its stories. Risk Basis names the rule that gave the
class. Make Risk Class a select list with those three options, so a
dashboard can filter on it.

## Statuses

Every Jira status belongs to one of three status categories: To Do, In
Progress or Done. A company cannot add a category. The five [board
statuses](board.md) map to Jira as follows.

| Board status | Jira status | Status category | Moved by                                                                                                                 |
| ------------ | ----------- | --------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Todo         | To Do       | To Do           | Creating the work item                                                                                                   |
| In Progress  | In Progress | In Progress     | The builder, or an automation rule on "Branch created"                                                                   |
| In Review    | In Review   | In Progress     | An automation rule on "Pull request created"                                                                             |
| Done         | Done        | Done            | An automation rule on "Pull request merged"                                                                              |
| Released     | Released    | Done            | An automation rule on "Deployment successful" to production, or the person who turns on the flag or approves the release |

Two statuses in the Done category keep "merged" and "people can use it"
apart, as on the board. Set the Resolution field on the transition into
Done, as Atlassian recommends for any status in the Done category, and keep
it on the way to Released.

The development triggers ("Branch created", "Pull request created", "Pull
request merged", "Deployment successful") work only when Jira Cloud is
connected to the source code tool, for example with the GitHub for Jira app.
With GitHub, the pull request links to the work item when its title or its
source branch name holds the work item's key. A key that appears only in a
commit message links the commit, not the pull request, so the pull request
triggers do not fire for that work item. Atlassian says these triggers do
not support self-hosted tools such as GitHub Enterprise Server.

## What Was Checked

Checked against Atlassian's documentation on 12 December 2026:

- The three default hierarchy levels, Premium and Enterprise for levels above
  epic, and that a hierarchy change cannot be undone.
- The default work types in a software space: Epic, Story, Task, Bug and
  Sub-task.
- The three status categories, that every status belongs to one, and that
  their colours cannot be changed.
- Custom statuses are allowed.
- The development triggers, and that they need a connected source code tool.
- The recommendation to set a resolution when work moves to a Done status.

Not stated in the pages read, and so not verified:

- Which status category Jira gives "In Review" or "Released" by default.
  The table above is this page's choice.
- Whether releasing a fix version changes a work item's status by itself.
  The table assumes it does not, so a rule moves it.
- Whether a company can add a status category. The pages describe three and
  give no way to add one.
- The exact steps to configure a rule that transitions on "Pull request
  merged". The trigger exists; no example for it was found.

## Sources

- [What are work types?](https://support.atlassian.com/jira-cloud-administration/docs/what-are-issue-types/)
- [Configure the work type hierarchy](https://support.atlassian.com/jira-cloud-administration/docs/configure-the-issue-type-hierarchy/)
- [What is a workflow status?](https://support.atlassian.com/jira-cloud-administration/docs/what-is-a-workflow-status/)
- [What is a resolution?](https://support.atlassian.com/jira-cloud-administration/docs/what-is-a-resolution-in-jira/)
- [What is a version?](https://support.atlassian.com/jira-software-cloud/docs/what-is-a-version/)
- [Jira automation triggers](https://support.atlassian.com/cloud-automation/docs/jira-automation-triggers/)
- [Link GitHub development information to Jira work items](https://support.atlassian.com/jira-cloud-administration/docs/use-the-github-for-jira-app/)

None of these pages shows a date.
