# Instructions Watcher

[ai-toolkit](../../../README.md) / [Practices](../../README.md) / [Herdr](../README.md)

This script wakes an agent session in Herdr when its instructions file gets a
new open entry. It is for the person who writes instructions for a session in
a Markdown file, often on another machine, and wants the session to start on
them without typing into its terminal.

The script polls the file. When an entry with `- state: open` appears, it sends
one fixed line to the session with `hc send`. The line carries no
instructions. It only tells the session to read the file, so the file stays
the one place instructions come from. The cost is one small Python process per
watched file, and a delay of a few seconds between saving an entry and the
wake.

## The Instructions File

An entry runs from its `## Entry <n>` heading to the next one. Its state is the
value of its first `- state:` line.

```markdown
## Entry 3

- date: 2026-12-10
- state: open

Rename the export command and update its tests.
```

## What It Does

- **Once per entry.** It records each entry number it has sent for in
  `notified.json` in its state folder, so it never sends twice for the same
  entry, even after a restart. Several new entries at once cause one send.
- **Waits for the file to settle.** It reads the file only after it has been
  unchanged for the settle time, so a file that syncs from another machine has
  arrived in full. A file that changes while it is read is read again on a
  later check.
- **Holds while the agent works.** When the progress file's front matter says
  `agent_status: working`, it holds the send and checks again after the retry
  time. With `--find`, it reads the progress file again after
  the lookup, in case the agent started meanwhile.
- **Retries a failed send.** When `hc send` fails, it records nothing and
  tries again after the retry time.
- **Keeps what it sent.** When `notified.json` cannot be written, it keeps the
  sent entries in memory and tries the write again on each check, without
  sending again.
- **Runs once.** A second copy with the same state folder sees the lock and
  exits.
- **Reacts only to `open`.** Changing an entry to any other state, or saving
  the file again unchanged, sends nothing.

## Settings

Each setting is an argument or an environment variable.

| Argument         | Variable               | Default                               | Meaning                                                                            |
| ---------------- | ---------------------- | ------------------------------------- | ---------------------------------------------------------------------------------- |
| `--instructions` | `WATCHER_INSTRUCTIONS` | required                              | the instructions file                                                              |
| `--progress`     | `WATCHER_PROGRESS`     | required                              | the file whose `agent_status` holds the send; a missing file counts as not working |
| `--target`       | `WATCHER_TARGET`       | required                              | the Herdr address, such as `server/t2`, or a session name when `--find` is given   |
| `--find`         | `WATCHER_FIND`         | none                                  | a command that takes the name and prints `<address>\t<status>`, one line per match |
| `--wake-line`    | `WATCHER_WAKE_LINE`    | required                              | the line to send                                                                   |
| `--state-dir`    | `WATCHER_STATE_DIR`    | `~/.local/state/instructions-watcher` | where `notified.json` and the lock live; use one folder per watched file           |
| `--hc`           | `WATCHER_HC`           | `hc`                                  | the `hc` command; give the full path under launchd                                 |
| `--poll`         | `WATCHER_POLL`         | 5                                     | seconds between checks                                                             |
| `--settle`       | `WATCHER_SETTLE`       | 5                                     | seconds the file must be unchanged before it is read; use 30 for a file that syncs |
| `--retry`        | `WATCHER_RETRY`        | 60                                    | seconds to wait after a failed send, or while the agent works                      |
| `--dry-run`      | `WATCHER_DRY_RUN=1`    | off                                   | log what it would send, and send nothing                                           |
| `--once`         |                        | off                                   | run one check and exit                                                             |

With `--find`, the send goes ahead only when the command prints exactly one
match. No match, or more than one, means no send and a retry later.

Try it first with `--dry-run --once`:

```sh
python3 instructions_watcher.py --dry-run --once \
  --instructions ~/notes/Instructions.md --progress ~/notes/Progress.md \
  --target server/t2 --wake-line "Read Instructions.md and start the open entry."
```

## Run It With launchd

Save this as `~/Library/LaunchAgents/com.example.instructions-watcher.plist`,
with your own paths. launchd starts programs with a short `PATH`, so give the
full path to `python3` and to `hc`.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.example.instructions-watcher</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>/Users/you/bin/instructions_watcher.py</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>WATCHER_INSTRUCTIONS</key>
    <string>/Users/you/notes/Instructions.md</string>
    <key>WATCHER_PROGRESS</key>
    <string>/Users/you/notes/Progress.md</string>
    <key>WATCHER_TARGET</key>
    <string>server/t2</string>
    <key>WATCHER_WAKE_LINE</key>
    <string>Read Instructions.md and start the open entry.</string>
    <key>WATCHER_HC</key>
    <string>/Users/you/.local/bin/hc</string>
    <key>WATCHER_SETTLE</key>
    <string>30</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/Users/you/Library/Logs/instructions-watcher.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/you/Library/Logs/instructions-watcher.log</string>
</dict>
</plist>
```

Start it:

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.example.instructions-watcher.plist
```

The log gets one line each time the decision changes, such as
`open=[3] notified=[3] new=[3] -> sent to server/t2`.

## Stop It

```sh
launchctl bootout gui/$(id -u)/com.example.instructions-watcher
```

`KeepAlive` restarts a process you only kill, so stop it with `bootout`. To
remove it for good, also delete the plist. To let it send for old entries
again, delete `notified.json` in its state folder.

## Tests

```sh
python3 -m unittest test_instructions_watcher
```

Run it in this folder. The tests use a stub in place of `hc` and send nothing.
