# Project Board

[ai-toolkit](../../../README.md) / [Practices](../../README.md) / [Software Factory](../README.md) / [Issue Templates](README.md)

Every GitHub project board uses the same five statuses and the same two
date fields, and all of them are computed from facts. Nobody types a date,
and nobody moves a card to Done or Released. A roadmap, a Gantt chart and a
critical path then work on any board, because the dates exist and are true.

A [reconciler](#the-reconciler) computes the values. This page is the
standard it follows, and the contract a project needs to write one.

## The Five Statuses

Each status is a fact that a program can read. A card has the last status in
this table whose fact is true.

| Status      | The fact                                                                                                  |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Todo        | The issue is open, and no branch or pull request is linked to it.                                         |
| In Progress | The issue is open, and a branch or a draft pull request is linked to it.                                  |
| In Review   | The issue is open, and a pull request that closes it is open and ready for review.                        |
| Done        | The issue is closed as completed. Its pull request, where it has one, is merged to the default branch.    |
| Released    | A successful deployment to production holds the merge commit of every pull request that closed the issue. |

Done and Released are two statuses because merged code is not yet a result.
A change can sit on main behind a release, a feature flag or an approval.
Only Released counts toward an epic's adoption measure.

- **A feature or an epic** takes its status from its sub-issues, and the
  table does not apply to it. It is Todo while every sub-issue is Todo, Done
  when every sub-issue is Done or Released, Released when every sub-issue is
  Released, and In Progress otherwise. Closing it by hand does not change
  that.
- **A change behind a feature flag or an approval** is Released when the flag
  is on for users or the approval is recorded. The project names the record
  the reconciler reads for that, such as a deployment to a named environment.
- **An issue with no sub-issues, closed as completed with no pull request**,
  is Released when it closes, because nothing waits for a deployment.
- **An issue closed as not planned** has no status. Its card is archived,
  and it does not count among its parent's sub-issues. A parent with no
  other sub-issues follows the table as a single issue.
- **A reopened issue** gets the status its facts give, which is Todo or In
  Progress.
- **A Released card stays Released**, whatever happens after. That holds for
  a reopened issue and for a feature or an epic that gains a sub-issue. The
  reconciler lists each such card in its report. It knows the card was
  Released from a third date field, Released on, which it fills once and
  never clears. The Status field cannot hold that fact, because Item closed
  sets it back to Done when the issue closes again.

## The Two Dates

The board has two date fields, Start date and Target date. The roadmap
layout takes them as its start and target.

| Item             | Start date                                                                                         | Target date                                                    |
| ---------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Story, task, bug | The day its first linked branch or pull request was created. Before that, the start of its sprint. | The day it closed. While it is open, its milestone's due date. |
| Feature          | The earliest start date of its sub-issues                                                          | The latest target date of its sub-issues                       |
| Epic             | The earliest start date of its features                                                            | The latest target date of its features                         |

An open issue with no milestone has no target date. The reconciler leaves
the field empty and lists the issue in its report. It does not guess.

A feature or an epic with no sub-issues that count takes its dates as a
single issue, by the first row.

## Sprints Are Milestones

Every sprint is a milestone with a due date, which is the sprint's last day.
A sprint starts the day after the previous sprint's due date. The project's
configuration gives the start of the first sprint.

A milestone belongs to one repository. A board that covers several
repositories has the same milestone, with the same title and due date, in
each of them.

Every story, task and bug gets a milestone when it is created, or its issue
says why it has none. A feature and an epic need none, because their dates
come from their sub-issues.

## Dependencies

When an issue cannot start before another one is finished, record it with
the issue's blocked-by relation, and not in prose.

```sh
gh issue create --title "[Story] …" --milestone "Sprint 12" --blocked-by 40
gh issue edit 41 --add-blocked-by 40
```

The critical path is the longest chain of blocked-by relations that ends at
a milestone, measured in days from the first start date to the last target
date. An issue on it that slips moves the milestone. GitHub marks a blocked
issue with an icon, and its documentation names no view that draws the
chain, so the reconciler computes the path and reports it.

## What GitHub Does by Itself

The board's built-in workflows make these moves. Leave the two that are on
by default turned on, so that a card reaches Done at once.

- **Item closed** sets Status to Done when an issue or a pull request on the
  board closes. It is on by default. It fires on every close, so an issue
  closed as not planned also lands in Done until the reconciler archives its
  card.
- **Pull request merged** sets Status to Done on the pull request's own card.
  It is on by default. The documentation does not say that it moves the card
  of the issue the pull request closes.
- **Auto-add to project** adds new and changed issues and pull requests from
  one repository that match a filter, such as `is:issue label:story`. It does
  not add items that existed before it was turned on. GitHub Free allows one
  auto-add workflow; Pro and Team allow five; Enterprise allows twenty.
- **Auto-close issue** closes the issue when its card's Status changes.
- **Auto-archive items** archives cards that match a filter, such as
  `is:closed updated:<@today-1m`.

A pull request that closes its issue with a closing keyword, such as
`Closes #12`, closes the issue when it merges into the default branch, and
Item closed then moves the issue's card to Done. GitHub ignores the keyword
when the pull request targets any other branch.

Nothing built in sets In Progress, In Review or Released, and nothing built
in fills a date field. The reconciler does both.

## The Reconciler

The reconciler is a job that reads the facts and writes the board's fields. A
project implements it against this contract.

**When it runs.** After each deployment to production, every night, and on
request. A project may also run it on issue and pull request events, so that
In Progress and In Review show within minutes.

**Inputs.**

- The board, as an owner and a project number.
- The repositories the board covers.
- The name of the production environment, and the record that says a flag is
  on where the project uses flags.
- The start of the first sprint.
- A token that can write to the project. The job's own `GITHUB_TOKEN` cannot
  reach a project. Use a GitHub App with read and write access to
  organisation projects, or a personal access token (classic) with the
  `project` and `repo` scopes for a user's board.

**What it reads.** For each issue on the board, it reads the state and the
close reason, the close date, the milestone and its due date, the sub-issues,
the blocked-by relations, and the linked branches and pull requests with
their merge commits. It also reads the successful deployments to production.

**What it writes.** Status, Start date, Target date and Released on, on the
board's cards and by the rules on this page. It archives the card of an issue closed as not
planned. It does not close, reopen, edit or label an issue, and it does not
change a milestone.

**Rules it keeps.**

1. **Dry run first.** By default it writes nothing. It prints each change it
   would make, with the card, the field, the old value, the new value and the
   fact behind it. It writes only when started with an explicit option. A
   person reads the dry run before the first writing run on a board.
2. **Never back from Released.** A card with a Released on date is
   Released, also when its facts, its sub-issues or its Status field no
   longer say so. A rollback or a
   fault after release is a new bug issue.
3. **The same result twice.** A second run with no new facts changes
   nothing.
4. **All reads before any write.** A read that fails stops the run, and no
   card is changed.
5. **It overwrites hand edits.** A status or a date set by hand is replaced
   at the next run, except on a card that is already Released.

**What it reports.** The changes it made, the critical path of each open
milestone, and what it could not compute. That list holds open issues with
no milestone, Released cards whose facts give another status, milestones with no due date, blocked-by relations that form a
loop, and issues whose start date is before the target date of an issue
that blocks them.

## How the Statuses Map to the Factory Stages

| Status      | Factory stages                                                                                                                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Todo        | [1. Intake](../stages.md#1-intake), [2. Make it measurable](../stages.md#2-make-it-measurable) and [3. Split into tasks](../stages.md#3-split-into-tasks). The card may start once the `needs-ready-check` label is gone. |
| In Progress | [4. Build the task](../stages.md#4-build-the-task)                                                                                                                                                                        |
| In Review   | [5. Verify the task](../stages.md#5-verify-the-task)                                                                                                                                                                      |
| Done        | [6. Assemble the increment](../stages.md#6-assemble-the-increment) and [7. Verify the increment](../stages.md#7-verify-the-increment)                                                                                     |
| Released    | [8. Approve and release](../stages.md#8-approve-and-release). [9. Measure value](../stages.md#9-measure-value) reads the measures from here.                                                                              |

Exploration has no card. It ends in an epic or a feature that enters Todo.

## Jira

[Jira](jira.md#statuses) gives the same five statuses and says which status
category each one takes. That page does not cover the two dates yet.

## What Was Checked

GitHub's documentation was read on 13 December 2026. None of the pages
shows a date or names a plan.

- **Built-in workflows.** The page names Item closed and Pull request
  merged as on by default, and both set Done. It names no workflow for a
  release, a deployment or a tag, and none that sets a date.
- **Date fields.** A project date field is typed or picked from a calendar
  and has no default value. The roadmap layout takes a date or an iteration
  field for its start and its target, and can mark milestones.
- **Writing the fields.** The projects API page shows
  `updateProjectV2ItemFieldValue` with `singleSelectOptionId` for a single
  select field such as Status. Its heading covers date fields, and its
  example shows a text value. It says the mutation cannot change Milestone,
  which belongs to the issue.
- **Dependencies.** The documentation describes blocked-by and blocking
  relations and a "Blocked" icon on boards. It names no limit by plan. On a
  public repository of a personal account,
  `GET /repos/{owner}/{repo}/issues/{number}/dependencies/blocked_by` and
  `…/dependencies/blocking` answered 200 on the same day. `gh` 2.102.0 has
  `--blocked-by` on `gh issue create` and `--add-blocked-by` on
  `gh issue edit`. No dependency was created in this check, and no
  organisation plan or private repository was tried.
- **Sub-issues.** A parent takes up to 100 sub-issues and eight levels, and
  a sub-issue can be in another repository. `…/sub_issues` answered 200 in
  the same check.
- **Milestones.** The documentation scopes a milestone to a repository and
  shows its due date. It does not say whether the due date is required.

The auto-add, auto-close and auto-archive workflows and the closing keyword
were read on 12 December 2026 and not read again.

Two things were not checked. One is that a date value written through the
API shows on the roadmap. The other is how a deployment lists the commits it
holds. A project's reconciler proves both in its dry run.

## Sources

- [Using the built-in automations](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations)
- [Adding items automatically](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/adding-items-automatically)
- [Archiving items automatically](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/archiving-items-automatically)
- [Automating Projects using Actions](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/automating-projects-using-actions)
- [Using the API to manage Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects)
- [Linking a pull request to an issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue)
- [Creating issue dependencies](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-issue-dependencies)
- [REST API endpoints for issue dependencies](https://docs.github.com/en/rest/issues/issue-dependencies)
- [Adding sub-issues](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues)
- [About milestones](https://docs.github.com/en/issues/using-labels-and-milestones-to-track-work/about-milestones)
- [About date fields](https://docs.github.com/en/issues/planning-and-tracking-with-projects/understanding-fields/about-date-fields)
- [Customizing the roadmap layout](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/customizing-the-roadmap-layout)
