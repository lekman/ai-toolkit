# How to Write a Plan for Review

A plan is one Markdown file that a reviewer reads as diagrams. Write it so
that each diagram makes one claim the reviewer can agree or disagree with.

## The File

````markdown
# <What the plan delivers>

> Goal: <One sentence: what is true for the user when this is done.>

## Decisions

### D1: <A question the reviewer answers>

<Optional context.>

- (recommended) <The option you would pick>
- <Another option>

## Views

### What changes: <A claim of four or more words>

<One or two sentences.>

```d2
<one diagram>
```

## Steps

1. <Step title>
   - depends: <step numbers>
   - touches: <d2 ids of the parts it changes>
   - pr: <a letter per pull request>

## Risks

- <What could go wrong, and what you would do>
````

The sections come in this order: Decisions, Views, Steps, Risks. Views and
Steps are required.

## Decisions

Ask only what the reviewer must decide. Each decision has 2 to 4 options,
and you mark the one you would pick with `(recommended)`. A decision keeps
its number when you revise the plan.

## Views

Each view is one `### <Kind>: <claim>` heading with one `d2` block. The
usual kinds, in this order when the plan needs them:

- **What changes**: always first. The parts and how they connect, with
  each part marked new, changed or removed.
- **How it flows**: a request or a job from start to end. Use
  `layout: sequence` for a sequence.
- **What data**: tables or records. Use `shape: sql-table`.
- **What states**: the states a thing moves through.
- **What order**: the order of the work or the rollout.

Name the claim in the title, as "Exports run in a worker, outside the API
request", and not "Architecture".

## Classes

Describe structure only. Colours come from the plugin.

- **Shape is the kind of thing:** `service`, `store`, `queue`, `person`,
  `external`.
- **Status is what the plan does to it:** `new`, `changed`, `removed`.
  A part without a status stays as it is.

```d2
backend: orders-api {
  api: Export endpoint {class: [service; changed]}
  jobs: Export queue {class: [queue; new]}
  api -> jobs: queues export {class: new}
}
```

## What the Check Rejects

- A decision with fewer than 2 or more than 4 options, or more than one
  recommended.
- A view with no d2 block or more than one, a d2 error, an unknown class, a
  `style` set in the source, or a connection with no label.
- A view with more than 20 shapes. Above 12 it warns: split it into an
  overview and a detail view.
- A step that depends on a step that does not exist, steps that depend on
  each other in a cycle, and a `touches:` id that no view has.

It warns when the plan has no goal, a view title has fewer than four words,
the first view is not "What changes", or no part is marked new, changed or
removed.
