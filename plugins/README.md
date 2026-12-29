# Plugins

[ai-toolkit](../README.md)

Claude Code plugins distributed from this repo as a marketplace. A skill is a
reusable workflow: the procedure and reference knowledge are packaged once, and
you point it at a target that varies per run: a pull request, a logfile, a
path, or a spec.

## Add the Marketplace

```text
/plugin marketplace add lekman/ai-toolkit
/plugin install git@ai-toolkit
/plugin install planner@ai-toolkit
/plugin install obsidian@ai-toolkit
/plugin install wrap@ai-toolkit
/plugin install commander@ai-toolkit
/plugin install video@ai-toolkit
/plugin install share@ai-toolkit
/plugin install tasks@ai-toolkit
/plugin install meeting@ai-toolkit
/plugin install status@ai-toolkit
/plugin install skill-feedback@ai-toolkit
/plugin install plugins-offload@ai-toolkit
/plugin install source-audit@ai-toolkit
/plugin install diagrams@ai-toolkit
/plugin install catalog@ai-toolkit
/plugin install screen-compare@ai-toolkit
/plugin install plan-review@ai-toolkit
/plugin install dependabot@ai-toolkit
/plugin install tone@ai-toolkit
/plugin install mail@ai-toolkit
/plugin install slideshow@ai-toolkit
```

Then invoke a skill, for example `/git:commit`.

## What Each Plugin Does

- **git**, [commit](git/skills/commit/SKILL.md) / [pr](git/skills/pr/SKILL.md)
  / [ci](git/skills/ci/SKILL.md) / [purge](git/skills/purge/SKILL.md):
  analyse changes and create grouped conventional commits with QA checks and
  strict hook compliance; open pull requests from the repository's own template,
  falling back to a tracker-agnostic
  [default](git/templates/pull_request_template.md). The CI skill checks review
  threads and build results before merging. Ships a `PreToolUse`
  [stack guard](git/hooks/stack-guard.sh) that blocks a `gh pr create`
  against the default branch when the branch shares files or commits with one
  of your open pull requests, and redirects to `gh stack`. A shared lockfile or
  changelog does not count, and no typed escape gets past any other overlap. A second `PreToolUse`
  [config guard](git/hooks/config-guard.ts) refuses an edit to an existing
  lint, format or check config and tells the agent to fix the code, with an
  exemption file that only a person writes. Purge fast-forwards the default branch and clears
  merged branches local and remote, judging "merged" from the pull request
  rather than the commit graph, because a squash merge leaves none of the
  branch's commits on the default branch. See [git/README.md](git/README.md).
- **dependabot**, [triage](dependabot/skills/triage/SKILL.md) /
  [onboard](dependabot/skills/onboard/SKILL.md): check which repositories
  have alerts and configure grouped dependency updates.
- **mail**, [junk](mail/skills/junk/SKILL.md): triage Junk Email and mark
  unread messages in Archive and Deleted Items as read. See [Mail](mail/README.md)
  for interactive and unattended runs.
- **planner (goal workflow)**, [goal](planner/skills/goal/SKILL.md) /
  [execute](planner/skills/execute/SKILL.md): agree a Definition of Done as a
  Test Plan with the operator, then execute it autonomously to a validated
  result. The plan document is the contract between the executing agent and a
  separate reviewing identity: one agent's goal is to complete the work, the
  other's is to verify the goal plan was met.
- **obsidian**, [dashboard sync skills](obsidian/README.md) (add, tick,
  wrapup, sync-todo, focus) plus the
  [write protocol](obsidian/rules/dashboard-write.md) every dashboard-writing
  skill follows — refuse on an iCloud conflict copy, snapshot outside the
  vault, then verify — because the vault has no version control and several
  agents write to one file: resolve the active client by discovery from the
  working directory and read/write a `Dashboard.md`, without hardcoding any
  client name. Client identities live only in a local, uncommitted config.

- **commander**, [roll-call](commander/skills/roll-call/SKILL.md) /
  [dispatch](commander/skills/dispatch/SKILL.md) /
  [scale](commander/skills/scale/SKILL.md) /
  [restart](commander/skills/restart/SKILL.md) /
  [restore](commander/skills/restore/SKILL.md) /
  [wrap](commander/skills/wrap/SKILL.md): run one long-lived session that
  plans and delegates instead of doing the work. It checks which named worker
  sessions are up against a local roster, sends each task to its owner
  through Herdr, one handoff per message with its id first and a reply
  contract, tracks open handoffs in a ledger, and recommends
  another session when work queues behind a busy one. In a Herdr terminal, a
  Stop hook sends a turn back for a **To do** list when its reply reads as an
  ask without one, so Atlas sees what waits on the owner. `/commander:restart` resumes the
  sessions in their Herdr terminals after an update, and `/commander:restore`
  brings them and the links to other machines back after a reboot.
  `/commander:wrap` ends the day for every client in one run, with a dry run
  that changes nothing. See
  [commander/README.md](commander/README.md).
- **wrap**, [day](wrap/skills/day/SKILL.md) /
  [session](wrap/skills/session/SKILL.md) /
  [handover](wrap/skills/handover/SKILL.md): close the working day (dashboard
  reconcile, rollover, archive, git prune, day report); close a long session by
  writing a `.tmp/session-handover.md`, with learning recommendations the next
  session judges, injected automatically at session start by the plugin's
  hook; and hand work to an agent that has no context by writing a vault note
  to the [handover contract](wrap/HANDOVER.md): constraints before tasks, each
  task with its verification command, what is already done, and which earlier
  beliefs turned out wrong. See [wrap/README.md](wrap/README.md).
- **planner**, [triage](planner/skills/triage/SKILL.md): reorder a day and
  offload what does not fit, or spread a week by `📅` deadline and calendar
  load. The one planning skill that always proposes and never writes
  unconfirmed, because it changes the priority signal every other skill reads.
- **planner**, [pull](planner/skills/pull/SKILL.md): tomorrow's next task moved
  into today and started, for the moment today's list is clear and there is
  time left. Delegates choosing and starting to `next`; it owns only the move,
  and refuses while today still has open work.
- **planner**, [next](planner/skills/next/SKILL.md): the next task for one
  client, chosen and started in one command with no discussion. The dashboard's
  hand-maintained order is the priority signal, so it takes the first open item,
  moving only `🧾` admin jobs and items carrying no `[Details]` plan ahead of it.
  Claims the item before working, since several agents share one dashboard, and
  refines an unapproved plan to executable rather than executing it.
- **planner**, [today](planner/skills/today/SKILL.md): the day's open items
  across all clients from the task database, tracker-first (never calendars or a
  retrieval index first), with weekend fall-forward to Monday and clients
  kept visible as "All done" when nothing is open. Supplements the
  plate with live calendars: ICS feeds and, via the
  [calendar package](../packages/calendar/README.md), Office 365 over OAuth:
  meetings, admin-calendar checklists, and todo-style self-events. See
  [planner/README.md](planner/README.md).
- **tasks**, [work](tasks/skills/work/SKILL.md) and
  [report](tasks/skills/report/SKILL.md): the task MCP
  server for every session, over the tailnet. Agents search a client's open
  items in computed priority order, claim one before working on it, log
  progress, update fields at the revision they read, and complete it, instead
  of editing `Dashboard.md`. The report answers "what was done" for a time
  window and one or more clients, from the task log. The server is
  [packages/tasks-mcp](../packages/tasks-mcp). See
  [tasks/README.md](tasks/README.md).
- **meeting**, [notes](meeting/skills/notes/SKILL.md): turn a meeting that
  Yogurt or [Meetily](https://github.com/Zackriya-Solutions/meetily)
  recorded and transcribed on your Mac into a note in the client's vault folder, with
  summary, decisions, actions and open questions, each stamped with its
  transcript time. Works for meetings you cannot record in the meeting tool.
  A launchd job can start the write-up once Yogurt has written its summary.
  Clients listed as local-only have their transcript read by a local model
  only. See [meeting/README.md](meeting/README.md).
- **share**, [site](share/skills/site/SKILL.md) /
  [page](share/skills/page/SKILL.md) / [files](share/skills/files/SKILL.md):
  render a Markdown page or put a local site such as Storybook on
  the tailnet with `tailscale serve`, so it stays off the LAN and the internet,
  and register or remove sets of temporary files on a small tailnet-only files
  site. The site groups each set under the Claude Code session that shared it
  and shows when it was shared and when it is removed. See
  [share/README.md](share/README.md).
- **status**, [check](status/skills/check/SKILL.md): check whether the
  services you depend on are in an outage before retrying or debugging a
  failing call. A Bun script with no dependencies reads the official status
  feeds of Atlassian Statuspage sites (GitHub, Claude, Cloudflare and many
  more), Microsoft 365 and Azure, Google Workspace and AWS, and probes your
  own endpoints, from one services file in `~/.config/status`. See
  [status/README.md](status/README.md).
- **skill-feedback**, [log](skill-feedback/skills/log/SKILL.md) /
  [review](skill-feedback/skills/review/SKILL.md): log how each skill run
  went, then rank what to fix. A skill's last step appends one entry to a
  local log, and a private artifact database holds the shared copy for
  sessions that can reach it. The review groups failures by mode, scores
  severity, occurrence and detection, ranks by risk priority number and
  proposes changes without applying them. A Bun script does the validation,
  the grouping and the arithmetic. See
  [skill-feedback/README.md](skill-feedback/README.md).
- **plugins-offload**, [review](plugins-offload/skills/review/SKILL.md) and
  [toggle](plugins-offload/skills/toggle/SKILL.md): find
  the plugins and skills you have stopped using and turn off the ones you
  choose. Claude Code records when each skill was last used. A script joins
  that record with your enabled plugins and your own skills and lists what has
  gone unused for a number of days. It marks a plugin whose hooks, agents or
  MCP server may still be in use, and the skill disables a plugin only after
  you say yes. The toggle turns a plugin you need now and then on for that
  work and off again afterwards. The script is TypeScript bundled to one file
  that runs under Node. See [plugins-offload/README.md](plugins-offload/README.md).
- **catalog**, [generate](catalog/skills/generate/SKILL.md): write and
  refresh a repository's catalog file from its code: the system, its
  components, the APIs they provide and the resources their infrastructure
  code declares. The file's JSON Schema decides which kinds, fields and link
  types it holds, so the plugin carries no format of its own beyond a small
  default. The skill asks you only for what the code cannot show, such as an
  owner, and marks those answers so the next run keeps them. The same script
  checks in CI that the file passes its schema and still matches the code. See [catalog/README.md](catalog/README.md).
- **plan-review**, [plan-review](plan-review/skills/plan-review/SKILL.md):
  review an agent's plan as diagrams before any code is written. The agent
  writes one Markdown plan with decisions, D2 views and steps, a check names
  what would make it hard to review, and each view is shown as an SVG in the
  conversation. You answer by replying, and the agent builds only an
  approved version. See [plan-review/README.md](plan-review/README.md).
- **screen-compare**, [compare](screen-compare/skills/compare/SKILL.md): put
  a reference next to what was built, screen by screen. Either side is a zip
  or folder of static HTML, a list of URLs, Storybook story ids or images you
  already have. One file names the pairs, every screen is captured at the
  same width, reviewers list what matches and what differs under each pair,
  and the result is an HTML report to share on the tailnet or as one file.
  See [screen-compare/README.md](screen-compare/README.md).
- **tone**, [write](tone/skills/write/SKILL.md): the house documentation
  tone for markdown, Word, PDF, and HTML deliverables: plain language, banned
  filler and empty modifiers, UK English, title case headings, and export-safe
  markdown structure. Pairs with the copyable [rule](../rules/tone.md) scoped
  to `**/*.md`. Blog posts stay with the `lekman-blog` skill. See
  [tone/README.md](tone/README.md).
- **diagrams**, [draw](diagrams/skills/draw/SKILL.md) /
  [check](diagrams/skills/check/SKILL.md): hand-laid SVG diagrams in one
  house style on any machine, with eleven types, their values and an example
  of each, a light and a dark theme, and a script that draws, lints and
  renders them. System diagrams drawn from code go to the third-party
  archify skill when it is installed, else to Mermaid. Pairs with the
  copyable [rule](../rules/diagrams.md). See
  [diagrams/README.md](diagrams/README.md).
- **slideshow**, [slideshow](slideshow/skills/slideshow/SKILL.md): slide
  decks as one HTML file that plays offline, with builds a clicker steps
  through, an address for each build, type sized for the farthest seat and a
  still version for reduced motion. A reviewed copy of a third-party skill,
  pinned to one upstream commit and kept unchanged. Its
  [theme](slideshow/skills/theme/SKILL.md) skill puts a brand on the deck:
  colours, embedded fonts and logos from one theme file, with client themes
  kept on this machine and out of git. See
  [slideshow/README.md](slideshow/README.md).
- **video**, [storybook](video/skills/storybook/SKILL.md): record a
  narrated, subtitled tutorial video of a real interface from a YAML script.
  Playwright opens each Storybook story or page, a drawn cursor and highlight
  ring show each step, and ElevenLabs speaks each line, cached per line so a
  re-run pays only for edits. Writes an MP4, SRT and WebVTT subtitles, and a
  markdown transcript from one recorded timeline. Script text goes to
  ElevenLabs, so scripts never hold patient data or secrets. See
  [video/README.md](video/README.md).
- **source-audit**, [review](source-audit/skills/review/SKILL.md): review a
  repository's source for security weaknesses at one commit. One agent hunts
  for places where a trust boundary fails, and a fresh agent tries to
  disprove each candidate. The run leaves records under three verdicts,
  checked by a validator with no dependencies, for a release gate to read.
  A scan with no dependencies finds text a reviewer cannot see and a model
  still reads, in the source or in a skill before it is installed.
  See [source-audit/README.md](source-audit/README.md).
