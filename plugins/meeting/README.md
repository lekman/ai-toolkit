# Meeting

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Notes from meetings you cannot or will not record in the meeting tool. Two
cases come up often. You join another organisation's Teams or Google Meet and
recording is turned off for guests. Or the meeting tool could record, but its
recording would then sit on a server you do not control.

Yogurt and
[Meetily](https://github.com/Zackriya-Solutions/meetily) (MIT licence) both
record and transcribe on your Mac. They hear your microphone and the sound
of the call, so they need no bot in the call. This plugin writes the note from either one into your
Obsidian vault with `/meeting:notes`. It uses Yogurt when Yogurt.app is
installed, and Meetily otherwise. The practice behind it, and the approaches
not taken, are in [practices/meetings](../../practices/meetings/README.md).

Yogurt names the speakers when the call app gives names, links the meeting to
its calendar event with the invited people's emails, keeps the microphone and
the other side as separate audio tracks, and files meetings in folders.
Meetily 0.4.1 does none of these, so its notes name people only where the
transcript does.

## Tell People

A local transcript is still a record of what people said. When the organiser
turned recording off, that was their decision. Say at the start of the meeting
that you take notes with local transcription. Client contracts can also cover
meeting records, whatever tool makes them.

## Setup

Install the plugin: `/plugin install meeting@ai-toolkit`. It reads the vault
and client map from the obsidian plugin's `~/.claude/obsidian.json`. Then set
up one of the two recorders.

### Yogurt

1. Install and open Yogurt. Grant the permissions macOS asks for.
2. Let other apps read your meetings in Yogurt's Settings, if Yogurt asks for
   it. Granting macOS recording permissions does not do this. On the Mac this
   was tested on (Yogurt 0.3.79), reading worked with no change, so check by
   running `bun scripts/yogurt.ts --list` before you change anything.
3. To have meetings filed in a folder per client, turn on changes in Yogurt's
   Settings. Without it the note is still written, and filing is skipped. The
   script says so when Yogurt refuses.
4. Optional: add Yogurt's MCP server for all projects, so a session can also
   search your meetings, ask about them or start a recording:

   ```bash
   claude mcp add --scope user yogurt -- /Applications/Yogurt.app/Contents/Resources/bin/yogurt-mcp
   ```

   The skill does not need it. Its script starts the same server itself.

### Meetily

1. Install Meetily: `brew install --cask meetily`.
2. Open it once and allow **Microphone** and **System Audio Recording** in
   System Settings › Privacy & Security.
3. In Meetily's settings, pick the transcription model. Whisper large-v3-turbo
   handles Swedish and other languages. Parakeet is faster and good for
   English. Leave Meetily's own summary off: this plugin writes the summary.

## Audio

Meetily captures system audio with a Core Audio tap on the macOS default output
device (macOS 14.2 or later). No virtual audio driver such as BlackHole is
needed, and headphones work as they are, including AirPods.

- Connect the headphones and make them the macOS output **before** you start
  recording.
- Leave the meeting tool's speaker and microphone on "System default".
- Use headphones rather than laptop speakers. With speakers, the microphone
  picks up the other people as well, and their words appear twice.

## Who Reads the Transcript

By default the session that runs `/meeting:notes` reads the transcript and
writes the summary, which with the hosted model means the transcript text is
sent to Anthropic. For a client whose meeting content must stay on the
machine, list it under `meetings.local_only`:

```json
{
  "meetings": {
    "local_only": ["Globex"]
  }
}
```

For those clients no hosted session reads the transcript. Yogurt already
writes its summary with its own model on this Mac, so a script can write the
note from that summary with no model at all:

```bash
A=$(ls -d ~/.claude/plugins/cache/ai-toolkit/meeting/*/ | sort -V | tail -1)scripts/auto.ts
bun "$A" write <meeting id> [--client <Client>]
```

It prints only the note's path and counts. The note has what Yogurt's
summary has, and no transcript times, quotes or mood. For a full write-up
from the transcript, run `/meeting:notes` from `claude-local`
([practices/local-models](../../practices/local-models/README.md)). A hosted
session runs `write` for a Yogurt meeting and stops. For a Meetily meeting it
exports the transcript and stops without reading it. The scripts need no MCP
server, so `claude-local` needs no extra setup.

- **Yogurt:** the hosted session runs [scripts/yogurt.ts](scripts/yogurt.ts),
  which asks Yogurt's MCP server for the meeting, writes the transcript, your
  own notes and Yogurt's summary into the vault, and prints only metadata. The
  skill tells the session not to call Yogurt's MCP tools that return content
  (`get_meeting`, `get_transcript`, `export_meeting`, `search`, `ask`).
  Nothing in Yogurt's MCP server enforces that, so if you add the server to
  Claude Code, the hosted model could still call them.
- **Meetily:** the hosted session exports the transcript into the vault with
  [scripts/export.ts](scripts/export.ts), which prints only metadata to the
  session. It reads a copy of Meetily's database and never changes Meetily's
  own files.

## Where Notes Go

```text
Clients/<Client>/Meetings/<YYYY-MM-DD> <Title>.md
Clients/<Client>/Meetings/Transcripts/<YYYY-MM-DD> <Title> — transcript.md
```

Notes from both sources go there. The note's frontmatter follows the vault's
schema (`type`, `client`, `status`, `stage: post-meeting`, `tags`, `created`)
and adds `date`, `source` and the recorder's meeting id. The client comes from
an argument, a Yogurt folder named after a client, the attendees' email
domains, or the working directory, in that order. Map domains to clients in
`~/.claude/obsidian.json`:

```json
{
  "meetings": {
    "domains": { "globex.example": "Globex" }
  }
}
```

After the note is written, a Yogurt meeting is filed in a Yogurt folder named
after the client, which the skill makes when it is missing.

If the note already exists, for example meeting prep written earlier, the
skill adds a `## Notes from the call` section at the end and leaves the rest
alone.

Every note follows [templates/meeting-note.md](templates/meeting-note.md). Its
**Shareable** part (attendees, summary, mood and momentum, decisions, actions)
is ready to paste into Teams or email. Its **Record** part is internal: the
same decisions and actions with transcript times and quotes, the evidence for
the mood, open questions and observations. For Meetily, the audio stays on the
Mac and the note links to it with a delete-by date.

## Write-ups on Their Own

On a Mac with Yogurt and [Herdr](../../practices/herdr/README.md), a launchd
job can start the write-up for you. Every 10 minutes it runs
[scripts/auto.ts](scripts/auto.ts), which looks at the meetings that ended in
the last 48 hours. It skips a meeting that is still recording, has no summary
from Yogurt yet, already has a note in a client's `Meetings` folder (a note
whose frontmatter holds its `yogurt_id`), or was handed over before. Each
other meeting is written up by its client:

- **A client not in `meetings.local_only`** goes to the Herdr terminal named
  `meetings` on this Mac, a Claude session named Meetings, as
  `/meeting:notes <id> <Client>`. The job starts it in the vault folder when
  it is missing.
- **A client in `meetings.local_only`** gets its note from the job itself,
  with no model and no Claude session. See below.
- **A meeting whose client cannot be found** waits in the pending file,
  because it could belong to a local-only client.

### A Local-Only Client's Note

The job writes the note from Yogurt's summary and the meeting's metadata. Yogurt's own model wrote that summary on this Mac, and the transcript is never read. The note goes to `Clients/<Client>/Meetings/<YYYY-MM-DD> <Title>.md` in the template's shape:

- **Shareable:** the attendees by company (from `meetings.domains`, else the email domain), each section of Yogurt's summary as a topic, its decisions, and its actions as checkboxes.
- **Record:** each action with the id of the task made for it.
- **What it leaves out:** transcript times, quotes and mood, which only a reading of the transcript gives. The note says so, and its frontmatter has `written_from: yogurt-summary`.

Yogurt's summary marks its sections with headings. The section headed "Next steps", "Action items", "Actions", "To do" or "Follow-ups" holds the actions, and the one headed "Decisions" the decisions. An item that starts with a bold name, as in `**Dana:** send the report`, names its owner. Any other item gets `Owner not named`.

Each action becomes a task for the client in the task database, through the tasks plugin's `tasks` command (`tasks add`, recorded as `meeting-auto`), with the owner and a link to the note in its summary. When the task database cannot be reached, the note is still written and its Record says which actions have no task.

When Yogurt has written no summary an hour after the meeting ended, the meeting gets one line in the pending file. The next run writes the note once the summary is there.

The job finds the client from the meeting's metadata only, never from what
was said, so no model reads a local-only client's transcript to sort it. It
reads five clues:

1. the Yogurt folders the meeting is in;
2. the calendar its event came from;
3. the attendees' email domains, through `meetings.domains`;
4. the folder Yogurt suggests;
5. words in the title that name a client.

A folder or a calendar names a client by the client's own name, or through
`meetings.folders` or `meetings.calendars` when the names differ. The client
names are the clients in `~/.claude/obsidian.json` and the folders under
`Clients` in the vault. When every clue that names a client names the same
one, the job files the meeting in that client's Yogurt folder and hands it
over. When two clues name different clients, it files nothing and lists the
meeting in the pending file with each clue, so you can file it yourself.

```json
{
  "meetings": {
    "calendars": { "Globex work": "Globex" },
    "domains": { "globex.example": "Globex" },
    "folders": { "Initech": "Initech Security" }
  }
}
```

Filing needs changes allowed in Yogurt's Settings. When filing fails, the job
logs it and still hands the meeting over.

The job reads no transcript. From Yogurt it takes the meetings' details,
calendar and suggested folder, and the summary. A hosted client's summary is
only checked for being there. A local-only client's summary goes only into
the vault note and its actions into the task database; nothing that was said
reaches the log. It holds no secret. Its files are in `~/.claude/meeting`:

| File              | What it holds                                                                     |
| ----------------- | --------------------------------------------------------------------------------- |
| `auto.log`        | One line per meeting handed over, written or held back, and any errors            |
| `auto-state.json` | The meetings handed over or written, and the ones waiting                         |
| `pending.md`      | One line per waiting meeting, with the command to run; removed once it is handled |

Yogurt has no hook or event for a finished summary: its MCP server has no such
tool and the app registers no URL scheme. So the job polls. A summary set to
manual in Yogurt's Settings is never written by itself, so no write-up starts.

Install it once, from the installed plugin. The job then runs the newest
installed version of the plugin, so an update needs no new install:

```bash
A=$(ls -d ~/.claude/plugins/cache/ai-toolkit/meeting/*/ | sort -V | tail -1)scripts/auto.ts
bun "$A" run --dry-run          # what it would send now, changing nothing
bun "$A" install                # every 600 seconds; --interval to change it
bun "$A" uninstall              # unloads the job; keeps ~/.claude/meeting
```

`install` needs `bun` and `hc` on the path, and the tasks plugin's `tasks`
command in `~/.local/bin` or on the path for a local-only client's tasks. It writes
`~/Library/LaunchAgents/com.lekman.meeting-auto.plist`. `--pin` runs the file
you installed from instead of the newest version.

## Known Gaps

### Yogurt gaps

- The skill has run against Yogurt 0.3.79 for listing meetings and for refusing
  a meeting that was still recording. A full export and filing has only run
  against a fake server in [scripts/yogurt.test.ts](scripts/yogurt.test.ts).
- Yogurt has no link that opens a meeting in the app, so the note links the
  exported transcript and the audio files instead.
- Where Yogurt keeps its data, and whether trashing a meeting removes the
  audio, has not been checked.
- The job's session handling has run only against fakes in
  [scripts/auto.test.ts](scripts/auto.test.ts). Against Yogurt 0.3.79 a dry
  run listed the meetings, found the note of one and held back the other for
  want of a client.
- The note from Yogurt's summary has run against one real meeting, whose
  summary had `##` sections and a "Next steps" list with bold owners. A
  summary in another shape still becomes topics, but its actions are found
  only under one of the action headings above.

### Meetily gaps

- Meetily 0.4.1's database has a `speaker` column (`mic` or `system`), but the
  code paths that save transcript segments do not fill it. A test recording
  confirmed it: microphone and system audio were both transcribed, into one
  unlabelled stream. The export adds **Me** and **Them** labels once Meetily
  fills the column.
- Segments are long (a one-minute test produced two), so the time stamped on a
  decision or action points to its segment rather than the exact sentence.
- Meetily saves each meeting's audio, plus a second copy of the transcript
  (`transcripts.json`), in `~/Movies/meetily-recordings/<meeting>/`. Deleting
  the meeting in the app removes it from the database but leaves that folder.
  Turn off audio saving in Meetily's Recordings settings if you only want
  text, and delete the folder by hand when you delete a meeting.
- The database layout is Meetily's internal format, not a published interface.
  A Meetily upgrade can change it. The tests in
  [scripts/export.test.ts](scripts/export.test.ts) pin the layout the script
  expects.
