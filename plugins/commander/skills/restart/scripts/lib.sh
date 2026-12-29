# shellcheck shell=bash
# Shared by the restart scripts. Source it; do not run it.
#
# collect_sessions prints one JSON object per open Claude Code session, built
# from its session file (~/.claude/sessions/<pid>.json) and, when the session
# runs in a Herdr terminal, from `hc get` for that terminal.
#
# Fields: pid, sessionId, name, nameSource, status, entrypoint, version, cwd,
# terminal, argv, state, label, named, rc, working, transcript, self, file,
# configDir, account, configEnv.
#   file       the session file the fields came from
#   configDir  the Claude account folder that holds it (~/.claude, ~/.claude-b, ...)
#   account    configDir with $HOME written as ~
#   configEnv  configDir when it is not ~/.claude: the relaunch needs
#              CLAUDE_CONFIG_DIR set to it, or Claude resumes nothing
#   transcriptAt  when the transcript was last written (epoch seconds), or null
#   transcriptAge seconds since then, or null
#   commander  argv runs --agent commander:commander
#   space, tab, where  the Herdr app's space and tab ids for the terminal, and
#            its "Space / Tab" label, from the terminal's labels; null outside Herdr
#   label    the --name in argv, else the session file's name
#   named    argv has --name, or the name was set with /rename (nameSource "user")
#   rc       argv has --remote-control, or bridgeSessionId is set. A session that
#            turned Remote Control on with /remote-control has only the second.
#   working  Herdr's state is not idle or done, or the session file's status is
#            not idle. Herdr reports a finished turn nobody has looked at as
#            "done", which is not working.

COMMANDER_HOME="${COMMANDER_HOME:-$HOME/.claude/commander}"
# shellcheck disable=SC2034 # used by the scripts that source this file
KEEP_FILE="$COMMANDER_HOME/restart.json"

# Inside a Herdr terminal, hc send wraps text in an <hc from="tN"> tag, so a
# shell cannot run the line and Claude reads /exit as a message. Without the
# caller variables the text arrives as typed (hc 0.1.22).
hc_raw() { env -u HC_SCOPE -u HC_TERMINAL_ID -u HC_TERMINAL_SOCKET hc "$@"; }

# True when the screen on stdin shows /exit's "Background work is running" dialog, open and
# waiting: its footer is the last line and its first choice is just above. Matching only the
# bottom of the screen keeps a conversation that quotes the dialog from matching. The footer
# is matched in any case: Claude Code 2.1.346 writes "esc to cancel", and older versions
# wrote "Esc to cancel".
background_dialog_open() {
  local tail8
  tail8=$(grep -v '^[[:space:]]*$' | tail -8)
  grep -q 'Exit and stop tasks' <<<"$tail8" && tail -1 <<<"$tail8" | grep -qi 'esc to cancel'
}

# True when the screen on stdin shows a session whose turn has ended while background work,
# such as a server started with a background command, still runs. Claude Code's footer then
# counts the work ("1 shell", "2 background tasks") and no longer offers "esc to interrupt".
background_only() {
  local tail8
  tail8=$(grep -v '^[[:space:]]*$' | tail -8)
  grep -Eq '(^|[^0-9])[0-9]+ (shells?|background tasks?)([^a-z]|$)' <<<"$(tail -1 <<<"$tail8")" \
    && ! grep -qi 'esc to interrupt' <<<"$tail8"
}

# True when the last line of the screen on stdin is the footer of a dialog that Esc closes
# with nothing chosen.
esc_dialog_open() {
  grep -v '^[[:space:]]*$' | tail -1 | grep -qi 'esc to cancel'
}

# True when the screen on stdin shows the "Code Mode (experimental)" prompt that Claude Code
# opens at start when CLAUDE_CODE_EXPERIMENTAL_CODE_MODE is set: its footer is the last line.
# Until it is answered the session does not start, and Herdr does not report claude-code.
code_mode_prompt_open() {
  local tail25
  tail25=$(grep -v '^[[:space:]]*$' | tail -25)
  grep -q 'Code Mode' <<<"$tail25" && tail -1 <<<"$tail25" | grep -qi 'esc to start without it'
}

# True when a terminal runs claude and Herdr reports it as claude-code. When the Code Mode
# prompt is open it presses Esc, which is the prompt's own default, "No, start without it",
# and returns 1, so a caller that waits looks again. Turning Code Mode on stays a person's
# choice in the session.
claude_back() { # terminal
  if hc read "$1" 2>/dev/null | code_mode_prompt_open; then
    hc_raw keys "$1" esc >/dev/null 2>&1
    return 1
  fi
  hc get "$1" 2>/dev/null \
    | jq -e '(.foreground.argv[0] // "" | test("(^|/)claude$")) and .status.app == "claude-code"' >/dev/null
}

# True when a terminal's program has ended and nothing replaced it. Such a terminal takes no
# text. It happens when the terminal was started with claude as its program and without --keep.
terminal_finished() { hc get "$1" 2>/dev/null | jq -e '.state == "finished"' >/dev/null; }

# Starts a kept shell terminal in a folder and prints its address. Arguments: folder, the
# Herdr space id or "", the "Space / Tab" label or "". The labels put it where the old
# terminal was listed.
new_shell_terminal() {
  local labels=()
  [ -n "$2" ] && labels+=(--label "herdr.space=$2")
  [ -n "$3" ] && labels+=(--label "where=$3")
  hc_raw run --bg --json --keep --no-parent --outlive-parent --no-notify --cwd "$1" \
    ${labels[@]+"${labels[@]}"} 2>/dev/null | jq -r '.address // empty' | grep .
}

# Herdr is available when hc is installed and its core answers.
herdr_available() {
  command -v hc >/dev/null 2>&1 && hc ls >/dev/null 2>&1
}

# The sessions folder of every Claude account on this machine: each
# ~/.claude*/sessions, one per CLAUDE_CONFIG_DIR. CLAUDE_SESSIONS_DIR replaces
# the search with one folder.
session_dirs() {
  if [ -n "${CLAUDE_SESSIONS_DIR:-}" ]; then echo "$CLAUDE_SESSIONS_DIR"; return; fi
  local d
  for d in "$HOME"/.claude "$HOME"/.claude?*; do
    [ -d "$d/sessions" ] && echo "$d/sessions"
  done
}

# The session file of a pid, in whichever account holds it.
session_file() {
  local d
  while IFS= read -r d; do
    [ -f "$d/$1.json" ] && { echo "$d/$1.json"; return; }
  done < <(session_dirs)
}

# The pid of the Claude Code session that runs this script, found by walking
# up the process tree. Empty when the caller is not a session (another machine).
find_self() {
  local p=$$
  while [ "${p:-1}" -gt 1 ]; do
    if [ -n "$(session_file "$p")" ]; then echo "$p"; return; fi
    p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  done
}

# The pid a terminal may show in place of a session's own: its parent, when the
# parent is the claude launcher (~/.local/bin/claude), which starts the installed
# version as a child and stays in the foreground. Empty when the parent is a
# session itself, because the terminal then belongs to the parent.
launcher_pid() {
  local parent
  parent=$(ps -o ppid= -p "$1" 2>/dev/null | tr -d ' ')
  [ -n "$parent" ] && [ "$parent" -gt 1 ] || return 0
  [ -z "$(session_file "$parent")" ] || return 0
  echo "$parent"
}

# True when a terminal whose foreground pid is $1 holds the session with pid $2.
holds_session() {
  [ -n "$1" ] || return 1
  [ "$1" = "$2" ] || [ "$1" = "$(launcher_pid "$2")" ]
}

# A file's last-write time in epoch seconds: GNU stat first, then BSD stat.
# In that order a miss prints nothing: GNU stat reads "-f %m" as a file
# system query and prints its details, while BSD stat rejects -c.
mtime() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1"; }

# When this machine last started, in epoch seconds: kern.boottime on macOS,
# btime in /proc/stat on Linux. COMMANDER_BOOT_TIME replaces it, for tests.
boot_time() {
  if [ -n "${COMMANDER_BOOT_TIME:-}" ]; then echo "$COMMANDER_BOOT_TIME"; return; fi
  sysctl -n kern.boottime 2>/dev/null | sed -n 's/^{ sec = \([0-9]*\),.*/\1/p' | grep . \
    || awk '/^btime/ {print $2}' /proc/stat 2>/dev/null
}

# The shell line that starts a session again in its folder.
# Arguments: folder, session id, whether a transcript exists (true|false),
# the account folder for CLAUDE_CONFIG_DIR or "", then the argv.
# Every line starts with env -u CLAUDE_CODE_CHILD_SESSION: a claude that
# inherits that variable from another Claude session writes no session file
# and no transcript. It also sets CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false,
# which turns off the grey suggestion Claude Code puts in an empty prompt:
# whoever reads the terminal cannot tell it from text a person typed. With a
# transcript, the line ends in --resume <id>.
launch_cmd() {
  local cwd="$1" sid="$2" tr="$3" conf="$4"; shift 4
  local cmd; cmd="cd $(printf '%q' "$cwd") && env -u CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false "
  [ -n "$conf" ] && cmd="${cmd}CLAUDE_CONFIG_DIR=$(printf '%q' "$conf") "
  cmd="$cmd$(printf '%q ' "$@")"
  [ "$tr" = true ] && cmd="$cmd--resume $sid"
  echo "$cmd"
}

# The newest write time of a session's transcript in an account folder, in
# epoch seconds, or nothing when it has none. Arguments: account folder, session id.
transcript_written() {
  local tfile w written=""
  for tfile in "$1"/projects/*/"$2".jsonl; do
    [ -e "$tfile" ] || continue
    w=$(mtime "$tfile") || continue
    [ -n "$w" ] || continue
    if [ -z "$written" ] || [ "$w" -gt "$written" ]; then written=$w; fi
  done
  echo "$written"
}

# With COMMANDER_COLLECT_STRICT=1, collect_sessions still prints what it found
# but returns 1 when Herdr's terminal list or one of its terminals could not be
# read, so the caller can tell a session that closed from one it did not see.
collect_sessions() {
  local self terms dir conf f pid parent term sid transcript tfile written w now seen=" " t list got missed=0
  self=$(find_self)
  terms=$(mktemp)
  if herdr_available; then
    if list=$(hc ls 2>/dev/null) && list=$(jq -r '.terminals[].address' <<<"$list"); then
      for t in $list; do
        if got=$(hc get "$t" 2>/dev/null) && [ -n "$got" ]; then
          jq -c --arg t "$t" \
            '{pid: .foreground.pid, terminal: $t, argv: .foreground.argv, fgcwd: .foreground.cwd, state: .status.state,
              space: .labels["herdr.space"], tab: .labels["herdr.tab"], where: .labels.where}' <<<"$got" >>"$terms" || missed=1
        else
          missed=1
        fi
      done
    else
      missed=1
    fi
  else
    missed=1
  fi
  while IFS= read -r dir; do
  conf=$(dirname "$dir")
  for f in "$dir"/*.json; do
    [ -e "$f" ] || continue
    pid=$(jq -r '.pid' "$f")
    kill -0 "$pid" 2>/dev/null || continue
    # A pid counts once, in the first account that holds it.
    case "$seen" in *" $pid "*) continue ;; esac
    seen="$seen$pid "
    term=$(jq -c --argjson p "$pid" 'select(.pid == $p)' "$terms" | head -1)
    if [ -z "$term" ]; then
      parent=$(launcher_pid "$pid")
      [ -z "$parent" ] || term=$(jq -c --argjson p "$parent" \
        'select(.pid == $p and ((.argv[0] // "") | test("(^|/)claude$")))' "$terms" | head -1)
    fi
    [ -n "$term" ] || term='{}'
    sid=$(jq -r '.sessionId' "$f")
    # The newest copy, when the transcript is under more than one project folder.
    transcript=false; written=null
    for tfile in "$conf"/projects/*/"$sid".jsonl; do
      [ -e "$tfile" ] || continue
      # The file can go between the -e test and the stat.
      w=$(mtime "$tfile") || continue
      [ -n "$w" ] || continue
      if [ "$written" = null ] || [ "$w" -gt "$written" ]; then written=$w; fi
      transcript=true
    done
    now=$(date +%s)
    jq -c --argjson term "$term" --argjson transcript "$transcript" --arg self "$self" \
      --arg file "$f" --arg conf "$conf" --arg home "$HOME" \
      --argjson written "$written" --argjson now "$now" '
      ($term.argv // []) as $a
      | def after($flag): ($a | index($flag)) as $i | if $i then $a[$i + 1] else null end;
      {pid, sessionId, name, nameSource, status, entrypoint, version,
       cwd: ($term.fgcwd // .cwd),
       terminal: ($term.terminal // null),
       argv: ($term.argv // null),
       state: ($term.state // null),
       space: ($term.space // null),
       tab: ($term.tab // null),
       where: ($term.where // null),
       label: (after("--name") // .name),
       named: (($a | index("--name")) != null or .nameSource == "user"),
       rc: (($a | index("--remote-control")) != null or .bridgeSessionId != null),
       working: ((($term.state // "idle") | IN("idle", "done") | not) or (.status != "idle")),
       transcript: $transcript,
       self: (($self != "") and (.pid == ($self | tonumber))),
       file: $file,
       configDir: $conf,
       account: (if ($conf | startswith($home + "/")) then "~" + ($conf | ltrimstr($home)) else $conf end),
       configEnv: (if $conf == ($home + "/.claude") then null else $conf end),
       transcriptAt: $written,
       transcriptAge: (if $written == null then null else $now - $written end),
       commander: ((after("--agent") == "commander:commander") or ($a | index("--agent=commander:commander")) != null)}' "$f"
  done
  done < <(session_dirs)
  rm -f "$terms"
  [ "${COMMANDER_COLLECT_STRICT:-}" = 1 ] && [ "$missed" = 1 ] && return 1
  return 0
}
