---
name: work
description: How an agent works with dashboard items through the tasks MCP tools — find work, claim it, record progress, finish it, and add new items — without editing Dashboard.md. Use whenever a session picks up, updates, adds or completes a task, or asks what is open for a client.
---

# Work With Tasks

The `tasks` MCP server holds every client's work items in one database. Use
its tools instead of editing `Dashboard.md`. Every write names you, lands in
the item's history, and is checked against what you last read.

## Who You Are

Every write takes `by`: your session name, exactly as other sessions address
you (for example `Builder` or `Commander`). Use the same name every time. It
is how a claim is recognised as yours.

## Without the MCP Tools

A session started before the tasks plugin was installed or updated has no
`tasks` MCP tools until it restarts. Use the `tasks` command from Bash
instead. It calls the same server, so the same checks, claims and history
apply:

```bash
tasks --by <your session name> search --client <id> --unclaimed
tasks --by <your session name> claim <id>
tasks --by <your session name> start <id> --note "picked up"
tasks --by <your session name> log <id> "halfway"
tasks --by <your session name> state <id> review --note "opened acme/api#12"
tasks --by <your session name> done <id> --note "set up the runner"
tasks --by <your session name> add --client <id> --title "…" --day tomorrow --owner <who> --waiting-on <who>
tasks --by <your session name> add --client <id> --title "…" --research
```

`tasks --help` lists every command, and `--json` prints the server's answer.
If `tasks` is not found, install it once:
`python3 ~/.claude/plugins/cache/ai-toolkit/tasks/*/scripts/tasks install`.

## Find Work

1. `client_list` once per session, for the client and workstream ids.
2. `task_search` with `clientId`. It returns open items, most important
   first, by computed priority and then urgency from the due date. Add
   `unclaimed: true` to see only what nobody holds, and
   `kinds: ["work", "admin"]` to leave research out when you choose what
   to do now.
3. `task_get` the one you choose, to read its summary, log and current
   `revision`.

Do not reorder by your own judgement: the order comes from business value,
effort and due date. If an item's order looks wrong, its value or effort is
wrong. Say so and set it with `task_update` rather than working around it.

## Claim Before You Start

`task_claim` before any work. A claim held by another agent is refused, and
that refusal is the point: pick another item or ask that agent. Do not pass
`force` unless the operator says the other agent has gone away.

If you stop without finishing, `task_release` so someone else can pick it up.

The plugin's trace hooks enforce this. `git commit` and `git push` are refused
until this session has claimed or added a task. `gh pr create` and completing
a task are also refused until the task has a Details page: a Markdown page in
the vault beside the client's other Details pages (the `detailsId` of another
task of the same client shows where), saying what was done, why, and the
evidence (pull requests, commits, files, results). One sentence is enough when
there is little to say. Set the task's `detailsId` to the page's file name in
lower case with hyphens, without `.md`.

## Record Progress

- `task_log` for a progress note: 160 characters, the status at the time
  (`doing`, `blocked`, `review`, `approved`, `merged`). The log is append only and never edited.
- `task_update` for fields: `state`, `summary`, `scheduledFor`, `due`,
  `businessValue`, `effort`, `blocked` with `blockedOn`, `pullRequests`, and
  so on. Pass the
  `revision` you read. Set a field to `null` to clear it. Add `note` to log
  in the same call.
- Keep `summary` to the current state in about 550 characters. History
  belongs in the log, not the summary.
- Set `due` only for a real external deadline. A due date raises urgency, so
  an invented one makes every real deadline weaker.

## Link Your Pull Requests

When you open a pull request for an item, add it to the item's
`pullRequests` with `task_update`, as `owner/repo#number`. Give the whole
list: read the item, append yours, and pass the revision. Dashboards then show
the item's own pull requests instead of every one that mentions its ticket.
Leave merged ones in the list; they show the work that was done.
From Bash, `tasks set <id> --pr owner/repo#number` does the read, the
append and the revision for you.

Set the state to `review` in the same update. From there gh-events moves the
item on its own, through these states:

| State      | Meaning                                                         | Set by                 |
| ---------- | --------------------------------------------------------------- | ---------------------- |
| `review`   | A pull request waits for review                                 | you, when you open it  |
| `approved` | Approved, not merged                                            | gh-events, on approval |
| `merged`   | Merged, not yet in a release                                    | gh-events, on merge    |
| `done`     | In a published release, or merged in a repo that never releases | gh-events              |

gh-events moves an item to the least advanced state among its pull
requests, only ever forward, and past your claim. A pull request it cannot
see counts as `review`; one closed without merging is left out. Set the
state yourself when gh-events cannot know it, for example when changes are
requested and the item goes back to `doing`.

## Finish

For work with pull requests, stop once they are open and linked: do not call
`task_complete` on a merge, because the release sets `done`. For work with
no pull request, `task_complete` with the revision and a short note on what
was done. It records the day and clears your claim and any blocked details.

## Add New Work

`task_search` with `text` first, so the same work is not added twice. Then
`task_add` with the client, a title that states the outcome, and a workstream
from `client_list` when one fits. Set `businessValue` and `effort` when you
know them; until both are set, the stored `priority` is used.

Set `kind` when the item is not plain work:

- `admin` for a quick administrative job. Planners take it ahead of project
  work.
- `research` for open-ended reading or investigation. Planners never give a
  research item a day, so leave `scheduledFor` out unless the owner asked
  for one. From Bash, `tasks add --research` leaves it unscheduled.

### Research for Several Clients

When one piece of research serves more than one client, keep it in one
place and apply it per client:

1. **One research item** under the owner's own company client, with
   `kind: "research"`, no `scheduledFor`, and a client-neutral title.
2. **One research note** as its Details page, `Research/<topic>.md` in the
   vault, from the tasks plugin's
   [research note template](../../templates/research-note.md): question, why
   it matters, sources, findings, status, and the items it applies to. Set
   the research item's `detailsId` to the note's file name in lower case
   with hyphens. No client names or client data go in the note.
3. **One small "apply it" item per client**, `kind` left as work, under that
   client. Its Details page lives in that client's own folder, links to the
   research note, and holds that client's conclusions. Add each one to the
   note's "Applies to" list.

A client's conclusions never go in the research note, and the research
itself is never copied into a client's folder.

## Answer a Session You Cannot Reach

Some machines reach only the tasks server, for example a laptop behind a
tunnel. A session there can receive messages from other machines but has no
route to send one back. Answer through the task database instead:

- `message_send` with `to` (the other session's name, as it addressed you,
  for example Commander or Lekman), the `clientId` the message is about, and
  the text. A relay delivers it to that session.
- `message_inbox` with `to` set to your own session name reads the replies
  sent to you. Mark the ones you have read with `message_delivered`.

A message is about one client. A token limited to some clients sends and
reads only their messages.

## When a Write Is Refused

| Refusal                     | What to do                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------ |
| "is not at revision N"      | Someone wrote first. `task_get`, check what changed, retry.                          |
| "is claimed by X"           | Leave it. Pick another item or ask X.                                                |
| "no item"                   | The id is wrong. Find it with `task_search`.                                         |
| "item is not valid"         | The message names the field and the rule. Fix the value.                             |
| HTTP 401, or no tasks tools | The token in this machine's Keychain is missing or wrong. Report it to the operator. |

Never retry a refused write unchanged, and never edit `Dashboard.md` to get
round a refusal.
