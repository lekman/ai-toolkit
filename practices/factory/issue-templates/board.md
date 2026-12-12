# Project Board Statuses

[ai-toolkit](../../../README.md) / [Practices](../../README.md) / [Software Factory](../README.md) / [Issue Templates](README.md)

Every GitHub project board uses the same five statuses with the same
meaning, so a card in one repository says the same thing as a card in
another. The statuses follow the work from an issue that is ready to an
increment that people use.

## The Five Statuses

| Status      | Description on the board                         | It means                                                                                     |
| ----------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Todo        | This item has not been started                   | No one works on it yet. A partly delivered item stays here, and its issue says what is left. |
| In Progress | This is actively being worked on                 | A builder, an agent or a person, works on it now, on a branch.                               |
| In Review   | Continuous integration; the pull request is open | Its pull request is open, the checks run and the reviewers read it.                          |
| Done        | Completed and integrated; on main                | The pull request is merged to the default branch. People cannot use it yet.                  |
| Released    | The feature is released and accessible by users  | People who use the product can use it.                                                       |

Done and Released are two statuses because merged code is not yet a result.
A change can sit on main behind a release, a feature flag or an approval.
Only Released counts toward an epic's adoption measure.

## What Moves a Card

| Into        | The event                                                            | Who or what moves it                                                                                                     |
| ----------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Todo        | The issue is created and added to the board                          | The board's auto-add workflow adds it. The status is set by the board's default or by the script that creates the issue. |
| In Progress | A builder takes the card and starts a branch                         | The agent or person who takes it                                                                                         |
| In Review   | A pull request that names the issue is opened                        | A GitHub Actions job on the pull request event                                                                           |
| Done        | The pull request merges into the default branch and closes the issue | The board's built-in workflows                                                                                           |
| Released    | The release that holds the change reaches the people who use it      | A GitHub Actions job on the release or deployment event, or the person who approves the release                          |

A card moves back when the work does, and no built-in workflow moves it
back. The builder moves it by hand: to In Progress when its pull request is
closed without a merge and the work goes on, or to Todo when the work stops.
A reopened issue goes back to Todo, moved by the person who reopens it.

## What GitHub Does by Itself

These are the moves the board's own workflows can make. They were checked
against GitHub's documentation on 12 December 2026.

- **Item closed** sets Status to Done when an issue or a pull request on the
  board closes. It is on by default.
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

So Done needs no script for completed work. Item closed fires on every
close, so an issue closed as not planned also lands in Done. Archive that
card by hand, or turn Item closed off and let a job set Done only when an
issue closes as completed, so that Done keeps its meaning.

A pull request that closes its issue with a closing
keyword, such as `Closes #12`, closes the issue when it merges into the
default branch, and Item closed then moves the issue's card to Done. GitHub
ignores the keyword when the pull request targets any other branch.

## What Needs a Script

The documentation names no built-in workflow for a pull request that is
opened, for a branch, or for a release, a deployment or a tag. These moves
need a GitHub Actions job that calls the GraphQL API
(`updateProjectV2ItemFieldValue`):

- **In Progress**, when the builder starts. The builder sets it, or a job on
  the `create` event for a branch that names the issue.
- **In Review**, on the `pull_request` event with the `opened` and
  `ready_for_review` types, for each issue the pull request closes.
- **Released**, on a successful deployment to production, for each issue
  closed by a pull request in that deployment. A published release that is
  not yet deployed does not count. When the change sits behind a feature
  flag or an approval, the card moves when the flag turns on for users or
  the approval is given, and the person who does that moves it, or a job on
  that event.

The job's own `GITHUB_TOKEN` cannot reach a project. GitHub's documentation
says to use a GitHub App with read and write access to organisation projects
for an organisation's board, or a personal access token (classic) with the
`project` and `repo` scopes for a user's board. Repository project access is
not enough.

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
category each one takes.

## Sources

- [Using the built-in automations](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations)
- [Adding items automatically](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/adding-items-automatically)
- [Archiving items automatically](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/archiving-items-automatically)
- [Automating Projects using Actions](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/automating-projects-using-actions)
- [Linking a pull request to an issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue)

None of these pages shows a date. The documentation was read on 12 December 2026.
