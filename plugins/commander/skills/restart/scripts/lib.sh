# shellcheck shell=bash
# Shared by the restart scripts. Source it; do not run it.
#
# collect_sessions prints one JSON object per open Claude Code session, built
# from its session file (~/.claude/sessions/<pid>.json) and, when the session
# runs in a Herdr terminal, from `hc get` for that terminal.
#
# Fields: pid, sessionId, name, nameSource, status, entrypoint, version, cwd,
# terminal, argv, state, label, named, rc, working, transcript, self.
#   label    the --name in argv, else the session file's name
#   named    argv has --name, or the name was set with /rename (nameSource "user")
#   rc       argv has --remote-control, or bridgeSessionId is set. A session that
#            turned Remote Control on with /remote-control has only the second.
#   working  Herdr's state is not idle or done, or the session file's status is
#            not idle. Herdr reports a finished turn nobody has looked at as
#            "done", which is not working.

SESSIONS_DIR="${CLAUDE_SESSIONS_DIR:-$HOME/.claude/sessions}"
COMMANDER_HOME="${COMMANDER_HOME:-$HOME/.claude/commander}"
# shellcheck disable=SC2034 # used by the scripts that source this file
KEEP_FILE="$COMMANDER_HOME/restart.json"

# Inside a Herdr terminal, hc send wraps text in an <hc from="tN"> tag, so a
# shell cannot run the line and Claude reads /exit as a message. Without the
# caller variables the text arrives as typed (hc 0.1.22).
hc_raw() { env -u HC_SCOPE -u HC_TERMINAL_ID -u HC_TERMINAL_SOCKET hc "$@"; }

# Herdr is available when hc is installed and its core answers.
herdr_available() {
  command -v hc >/dev/null 2>&1 && hc ls >/dev/null 2>&1
}

# The pid of the Claude Code session that runs this script, found by walking
# up the process tree. Empty when the caller is not a session (another machine).
find_self() {
  local p=$$
  while [ "${p:-1}" -gt 1 ]; do
    if [ -f "$SESSIONS_DIR/$p.json" ]; then echo "$p"; return; fi
    p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  done
}

collect_sessions() {
  local self terms f pid term sid transcript
  self=$(find_self)
  terms=$(mktemp)
  if herdr_available; then
    for t in $(hc ls | jq -r '.terminals[].address'); do
      hc get "$t" 2>/dev/null | jq -c --arg t "$t" \
        '{pid: .foreground.pid, terminal: $t, argv: .foreground.argv, fgcwd: .foreground.cwd, state: .status.state}' >>"$terms" || true
    done
  fi
  for f in "$SESSIONS_DIR"/*.json; do
    [ -e "$f" ] || continue
    pid=$(jq -r '.pid' "$f")
    kill -0 "$pid" 2>/dev/null || continue
    term=$(jq -c --argjson p "$pid" 'select(.pid == $p)' "$terms" | head -1)
    [ -n "$term" ] || term='{}'
    sid=$(jq -r '.sessionId' "$f")
    transcript=false
    ls "$HOME"/.claude/projects/*/"$sid".jsonl >/dev/null 2>&1 && transcript=true
    jq -c --argjson term "$term" --argjson transcript "$transcript" --arg self "$self" '
      ($term.argv // []) as $a
      | def after($flag): ($a | index($flag)) as $i | if $i then $a[$i + 1] else null end;
      {pid, sessionId, name, nameSource, status, entrypoint, version,
       cwd: ($term.fgcwd // .cwd),
       terminal: ($term.terminal // null),
       argv: ($term.argv // null),
       state: ($term.state // null),
       label: (after("--name") // .name),
       named: (($a | index("--name")) != null or .nameSource == "user"),
       rc: (($a | index("--remote-control")) != null or .bridgeSessionId != null),
       working: ((($term.state // "idle") | IN("idle", "done") | not) or (.status != "idle")),
       transcript: $transcript,
       self: (($self != "") and (.pid == ($self | tonumber)))}' "$f"
  done
  rm -f "$terms"
}
