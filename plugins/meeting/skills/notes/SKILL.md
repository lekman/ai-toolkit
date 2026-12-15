---
name: notes
description: Turn a meeting recorded and transcribed locally by Yogurt or Meetily into a meeting note in the client's Obsidian vault folder, with summary, decisions, actions and open questions, and file the meeting in a Yogurt folder named after the client. Respects a per-client rule that the transcript may only be read by a local model. Use when the user says "/meeting:notes", "write up the meeting", "notes from the call", or "summarise the meeting I just had".
user-invocable: true
allowed-tools: Read, Write, Bash
---

<!-- This skill follows the Agent Skills open standard: https://agentskills.io -->

# Meeting Notes

Yogurt or Meetily records and transcribes the meeting on this Mac. This skill
exports the transcript into the client's vault folder, writes the meeting note
beside it, and files the meeting in Yogurt.

Both sources go through a script that writes the transcript to a file and
prints only metadata, so listing and exporting never put what was said into
the session. Whether this session may then **read** the file depends on the
client (Step 2).

- **Yogurt:** [`scripts/yogurt.ts`](../../scripts/yogurt.ts) talks to Yogurt's
  MCP server (`yogurt-mcp` inside Yogurt.app).
- **Meetily:** [`scripts/export.ts`](../../scripts/export.ts) reads a copy of
  Meetily's database.

Do not call Yogurt's MCP tools for this skill, even when the session has them.
`get_meeting` returns the person's own notes and Yogurt's summary, and
`get_transcript`, `export_meeting`, `search` and `ask` return what was said.
The script gives the session the metadata it needs.

```bash
Y="bun ${CLAUDE_PLUGIN_ROOT}/scripts/yogurt.ts"
M="bun ${CLAUDE_PLUGIN_ROOT}/scripts/export.ts"
VAULT=$(jq -r .vault ~/.claude/obsidian.json)
```

## Step 1: Resolve the Source and the Meeting

Pick the source. An argument naming `yogurt` or `meetily` wins. Otherwise use
Yogurt when `/Applications/Yogurt.app` exists, and Meetily when it does not.

List recent meetings:

```bash
$Y --list --limit 5     # Yogurt: id, title, start, end, minutes, attendees with emails, call app, folders, recording
$M --list --limit 5     # Meetily: id, title, createdAt, segments, minutes
```

Use the newest meeting unless the user named another. Show the list and ask
which meeting with AskUserQuestion when the newest is still recording
(Yogurt `recording: true`), has zero segments (Meetily), or started more than
12 hours ago.

If the Yogurt script says the server did not start, ask the user to open
Yogurt and try again. An error that Meetily's database is not found means
Meetily has not recorded anything on this machine yet. Say so and stop.

## Step 2: Resolve the Client and Who May Read the Transcript

Resolve the client in this order, and ask with AskUserQuestion, listing the
client names from `~/.claude/obsidian.json`, when none of them names one:

1. an argument naming a client;
2. a Yogurt folder the meeting is already in whose name is a client name, or
   a key in `meetings.folders` in `~/.claude/obsidian.json` (a map from
   folder name to client name);
3. the calendar its event came from, by client name or through
   `meetings.calendars`;
4. the attendees' email domains against `meetings.domains` (a map from
   domain to client name), ignoring the user's own domains;
5. the working directory against `clients` in `~/.claude/obsidian.json`.

The client names are the clients in `~/.claude/obsidian.json` and the
folders under `Clients` in the vault. Use only these details, never the
transcript, to find the client.

Then read `meetings.local_only` (a list of client names, absent means empty):

- **Client not in the list**: this session reads the transcript and writes the
  note.
- **Client in the list, session on a local model** (`ANTHROPIC_BASE_URL`
  points at `localhost` or `127.0.0.1`): this session reads the transcript and
  writes the note.
- **Client in the list, session on the hosted model, Yogurt**: do not
  export. Run `bun ${CLAUDE_PLUGIN_ROOT}/scripts/auto.ts write <id> --client "<Client>"`,
  which writes the note from Yogurt's own summary with no model, adds its
  actions as tasks for the client, files the meeting, and prints only the
  note's path and counts. **Do not read the note.** Report the path and the
  counts, and stop. When Yogurt has no summary yet, it says so; tell the user
  to write the summary in Yogurt, or to run `/meeting:notes` from a
  `claude-local` session.
- **Client in the list, session on the hosted model, Meetily**: export the
  transcript (Step 3), then **stop without reading the file**. Tell the user
  to run `/meeting:notes` again from a `claude-local` session, which
  continues from Step 4.

```bash
jq -r '.meetings.local_only // [] | .[]' ~/.claude/obsidian.json
jq -r '.meetings.domains // {} | to_entries[] | "\(.key) \(.value)"' ~/.claude/obsidian.json
echo "${ANTHROPIC_BASE_URL:-hosted}"
```

## Step 3: Export the Transcript

```bash
DIR="$VAULT/Clients/<Client>/Meetings/Transcripts"
$Y --meeting <id> --out "$DIR/<YYYY-MM-DD> <Title> — transcript.md" --client "<Client>"
$M --meeting <id> --out "$DIR/<YYYY-MM-DD> <Title> — transcript.md"
```

Take the date from the meeting's start (Yogurt `start`, Meetily `createdAt`),
converted to local time, because both store UTC. Remove
`/ \ : * ? " < > |` from the title. The scripts refuse to overwrite. If the
file already exists, read only its frontmatter and compare `source` and
`yogurt_id` (Meetily: the `Recorded` line's time) with this meeting:

- **The same meeting**, for example exported by a hosted session and now
  continued in `claude-local`: use the file as it is and do not export again.
- **Another meeting** with the same date and title: export to
  `<YYYY-MM-DD> <Title> <HHmm> — transcript.md`, with the local start time, and
  use the same suffix for the note's file name.

Yogurt's export prints the speaker names, the line count, the linked calendar
event's title, the folder Yogurt suggests and the audio tracks (`me` is the
user's microphone, `them` the other side). Its file holds the invited people
with their emails, the calendar event, the user's own notes, Yogurt's summary
and the transcript. Yogurt refuses to export a meeting that is still
recording.

## Step 4: Write the Note

Read the exported transcript file.

- **Yogurt** lines read `**[mm:ss] Speaker:** text`. Speakers are named when
  the call app gave names. `Me` is the user, and `Them` is the other side of
  the call when the app gave no name. The user's own notes and Yogurt's
  summary come first. Use them to find topics, but take every decision,
  action, quote and time from the transcript itself.
- **Meetily** lines are labelled **Me** (the user's microphone) and **Them**
  (everyone heard through the speakers) when Meetily recorded the source, and
  unlabelled otherwise. Meetily 0.4.1 leaves them unlabelled.

A time points to the start of a paragraph, not the exact sentence. Name people
only when the transcript or the calendar invite names them. Do not guess who
said a line from its content.

Write `$VAULT/Clients/<Client>/Meetings/<YYYY-MM-DD> <Title>.md` from
[`templates/meeting-note.md`](../../templates/meeting-note.md), replacing every
`{placeholder}`. If that file exists (for example, prep notes written before
the meeting), add the template's sections under a `## Notes from the call`
heading at the end, set `stage: post-meeting` in its frontmatter, and change
nothing else above the heading.

The note has two parts:

- **Shareable** is what the user pastes into Teams or email for the people in
  the meeting and their team: attendees by company, a summary by topic, Mood
  and Momentum, decisions and actions. It holds no patient or personal data,
  no internal observations, and no speaker the transcript does not make clear.
- **Record** is internal: every decision and action with the transcript time
  and a short quote, the quotes behind the mood, Reading the Room, open
  questions, and observations.

Rules for the content:

- **Frontmatter** follows the vault's schema: `type: meeting`, `client`,
  `status: active`, `stage: post-meeting`, `tags` as a lowercase hyphenated
  list, and `created` as the day the note is written. `date` is the day of the
  meeting.
- **Attendees** are name and company only, without titles or credentials. Take
  them from the transcript, the meeting invite or the user, never from a guess.
- **Mood and Momentum** says how the meeting felt, where the work stands, what
  worries the other side raised, and whether a follow-up is needed. The
  transcript has words, not tone, so every line needs a quote under Mood
  Evidence. Put worries the other side raised in the Shareable part, worded
  neutrally. Put your own concerns, and anything that would be awkward to
  share, under Reading the Room.
- Every decision, action and open question in the Record carries the
  transcript time it came from, so the user can check it.
- An action with no clear owner gets `Owner not named` as its owner. Do not
  assign it to the user by default.
- Leave out a Record section that has nothing in it. In the Shareable part,
  write "None" instead, so a reader sees it was checked.
- Write nothing the transcript does not support. Transcription mishears names,
  product terms and numbers. Mark anything that looks misheard with `(?)`
  instead of correcting it silently.
- **Links:** link the exported transcript with a wikilink. For Yogurt, link
  the audio tracks the export reported with `file://` URLs; Yogurt keeps them.
  For Meetily, link the audio file the same way and set `audio_delete_by`
  (default: one week after the meeting). Do not copy audio into the vault.
- Write each paragraph and each list item on one line. Obsidian shows a line
  break inside a paragraph as a visible break, so wrapped lines read as stray
  breaks.
- Use British English and follow the house tone (`tone:write`).

## Step 5: File the Meeting in Yogurt

Skip this step for Meetily.

```bash
$Y --file <id> --folder "<Folder>"
```

`<Folder>` is the key in `meetings.folders` whose value is the client, or the
client's name when it has no such key. Skip the step when the meeting is in
that folder already. It makes the folder when it is missing, so each client has one Yogurt folder
and Yogurt's own search and `ask` can be limited to that client. Yogurt
refuses when changes are not allowed in its Settings. Say so once, and do not
retry.

## Step 6: Report

Reply with the note's path, the counts of decisions, actions and open
questions, and every action where the owner is the user. Do not add the
actions to the dashboard unless the user asks.
