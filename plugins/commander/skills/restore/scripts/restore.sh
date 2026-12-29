#!/usr/bin/env bash
# Brings back the sessions and machine links that a reboot lost. launchd runs it
# at login (install.sh).
# Usage: restore.sh [--dry-run] [--list FILE] [--herdr-wait S] [--key-wait S] [--allow-stale] [--force]
#   --dry-run      print what it would do; type nothing, log nothing in, write nothing
#   --list FILE    the session list (default ~/.claude/commander/last-sessions.json)
#   --herdr-wait S how long to wait for Herdr's core to answer (default 600)
#   --key-wait S   how long to wait for the SSH agent to offer keys (default 1800)
#   --allow-stale  also resume a transcript last written more than 24 hours ago
#   --force        run again although the restore for this boot has run
#
# In order:
#   1. Waits for Herdr's core to answer and for its terminals to settle.
#   2. Finds the machines in needs_login (`hc machine ls`). When there are some
#      and the SSH agent has no keys, posts one notification asking to unlock it.
#   3. Resumes every session in the list that is not running (choose.jq): in its
#      own terminal when that sits at a shell, else in a new tab in its space.
#      Commander sessions last.
#   4. Waits for the agent's keys, up to --key-wait, then logs each machine in.
#   5. Writes ~/.claude/commander/last-restore.md and .json, and posts a summary.
# Sessions come before the keys so they are back while 1Password is still locked.
#
# The session that runs this script, when one does, is never typed into. Right
# before typing into a terminal the script checks again that the terminal sits
# at a shell and that the session is not running, so no line is sent twice.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
restart="$here/../../restart/scripts"
# shellcheck source=../../restart/scripts/lib.sh
. "$restart/lib.sh"

dry=0; list="$COMMANDER_HOME/last-sessions.json"; herdr_wait=600; key_wait=1800
allow_stale=false; force=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry=1; shift ;;
    --list) list="$2"; shift 2 ;;
    --herdr-wait) herdr_wait="$2"; shift 2 ;;
    --key-wait) key_wait="$2"; shift 2 ;;
    --allow-stale) allow_stale=true; shift ;;
    --force) force=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }

result_json="$COMMANDER_HOME/last-restore.json"
result_md="$COMMANDER_HOME/last-restore.md"
log() { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*"; }
started=$(date +%s)
boot=$(boot_time)

# Herdr's macOS app and core: hc is the core, herdr-app the window with its spaces and tabs.
app() { command -v herdr-app >/dev/null 2>&1 && herdr-app "$@"; }

notify() { # message
  [ "$dry" = 1 ] && { log "would notify: $1"; return; }
  log "notify: $1"
  if [ -n "${COMMANDER_NOTIFY:-}" ]; then "$COMMANDER_NOTIFY" "$1"; return; fi
  osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Commander restore"' \
    -e 'end run' "$1" >/dev/null 2>&1 || true
}

# ---- Results, kept as JSON lines until the end -------------------------------------------
sessions_out=$(mktemp); machines_out=$(mktemp)
trap 'rm -f "$sessions_out" "$machines_out"; [ -n "${lock:-}" ] && rm -rf "$lock"' EXIT
add_session() { # label sessionId outcome terminal detail
  jq -nc --arg l "$1" --arg s "$2" --arg o "$3" --arg t "$4" --arg d "$5" \
    '{label: $l, sessionId: $s, outcome: $o, terminal: (if $t == "" then null else $t end), detail: (if $d == "" then null else $d end)}' >>"$sessions_out"
}
add_machine() { # name outcome detail
  jq -nc --arg n "$1" --arg o "$2" --arg d "$3" '{name: $n, outcome: $o, detail: (if $d == "" then null else $d end)}' >>"$machines_out"
}
write_result() { # herdr-reached complete note
  local r
  r=$(jq -n --argjson boot "${boot:-null}" --argjson started "$started" --argjson finished "$(date +%s)" \
    --argjson herdr "$1" --argjson complete "$2" --arg note "$3" --argjson dry "$([ "$dry" = 1 ] && echo true || echo false)" \
    --arg list "$list" --argjson recorded "$(jq '.recordedAt // null' "$list" 2>/dev/null || echo null)" \
    --slurpfile s "$sessions_out" --slurpfile m "$machines_out" \
    '{bootTime: $boot, startedAt: $started, finishedAt: $finished, herdr: $herdr, complete: $complete,
      dryRun: $dry, listFile: $list, listRecordedAt: $recorded, note: (if $note == "" then null else $note end),
      sessions: $s, machines: $m}')
  if [ "$dry" = 1 ]; then echo; jq -r -f "$here/render.jq" <<<"$r"; return; fi
  mkdir -p "$COMMANDER_HOME"
  jq . <<<"$r" >"$result_json.tmp" && mv "$result_json.tmp" "$result_json"
  jq -r -f "$here/render.jq" <<<"$r" >"$result_md"
  RESULT="$r"
}

# ---- One run at a time, once per boot ------------------------------------------------------
if [ "$dry" = 0 ]; then
  mkdir -p "$COMMANDER_HOME"
  lock="$COMMANDER_HOME/restore.lock"
  if ! mkdir "$lock" 2>/dev/null; then
    holder=$(cat "$lock/pid" 2>/dev/null)
    # A lock with no pid that is under a minute old is still being set up by
    # another run: leave it, and keep the exit trap from removing it. An older
    # one was left by a run that died, and is taken over.
    if [ -z "$holder" ] && [ -n "$(find "$lock" -maxdepth 0 -mmin -1 2>/dev/null)" ]; then
      lock=""; log "Another restore is starting. Stopping."; exit 0
    fi
    if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then
      lock=""; log "Another restore runs (pid $holder). Stopping."; exit 0
    fi
    rm -rf "$lock"
    if ! mkdir "$lock"; then lock=""; exit 1; fi
  fi
  echo $$ >"$lock/pid"
  if [ "$force" = 0 ] && [ -s "$result_json" ] \
    && [ "$(jq -r 'if .herdr then .bootTime else null end' "$result_json")" = "$boot" ]; then
    log "The restore for this boot has run (see $result_md). --force runs it again."; exit 0
  fi
fi

# ---- 1. Herdr ------------------------------------------------------------------------------
log "Restore$([ "$dry" = 1 ] && echo " (dry run)"). List: $list"
end=$((SECONDS + herdr_wait))
until herdr_available; do
  if [ "$dry" = 1 ] || [ $SECONDS -ge $end ]; then
    log "Herdr's core did not answer."
    write_result false false "Herdr's core did not answer within ${herdr_wait}s, so nothing was restored. The session list is kept. Run restore.sh again once Herdr is up."
    [ "$dry" = 1 ] || notify "Herdr did not start, so no session was restored. See $result_md."
    exit 1
  fi
  sleep 5
done
log "Herdr's core answers."
if [ "$dry" = 0 ]; then
  # The window makes new tabs. At login it can start after the core, so wait for it a while.
  if command -v herdr-app >/dev/null 2>&1; then
    end=$((SECONDS + 120))
    until app ls >/dev/null 2>&1 || [ $SECONDS -ge $end ]; do sleep 5; done
  fi
  # The core brings back its kept terminals as it starts. Wait until their number holds still.
  last=-1; end=$((SECONDS + 60))
  while [ $SECONDS -lt $end ]; do
    n=$(hc ls 2>/dev/null | jq '.terminals | length')
    [ "$n" = "$last" ] && break
    last=$n; sleep 5
  done
fi

# ---- 2. Machines and the SSH agent ---------------------------------------------------------
machines=$(hc machine ls --json 2>/dev/null | jq -c -f "$here/machines.jq" 2>/dev/null)
[ -n "$machines" ] || machines='{"login":[],"all":[]}'
login=(); while IFS= read -r m; do [ -n "$m" ] && login+=("$m"); done < <(jq -r '.login[]' <<<"$machines")
log "Machines: $(jq -r '[.all[] | "\(.name) \(.state)"] | join(", ") | if . == "" then "none" else . end' <<<"$machines")"

# The agent ssh uses for the machines: IdentityAgent from ssh's own configuration, else SSH_AUTH_SOCK.
agent_socket() {
  if [ -n "${COMMANDER_SSH_AGENT:-}" ]; then echo "$COMMANDER_SSH_AGENT"; return; fi
  local target sock
  target=$(jq -r --arg n "${login[0]:-}" '.all[] | select(.name == $n) | .target // empty' <<<"$machines")
  [ -n "$target" ] && sock=$(ssh -G -- "$target" 2>/dev/null </dev/null | awk '$1 == "identityagent" {sub(/^identityagent /, ""); print; exit}')
  case "${sock:-}" in ""|none|SSH_AUTH_SOCK) echo "${SSH_AUTH_SOCK:-}" ;; *) echo "${sock/#\~/$HOME}" ;; esac
}
# A machine's state now (connecting, connected, needs_login, unreachable), or nothing when it is not listed.
machine_state() { hc machine ls --json 2>/dev/null | jq -r --arg n "$1" '.machines[]? | select(.name == $n) | .state'; }
# ssh-add -l exits 0 when the agent offers at least one key.
keys_ready() { SSH_AUTH_SOCK="$1" ssh-add -l >/dev/null 2>&1; }

sock=""
if [ ${#login[@]} -gt 0 ]; then
  sock=$(agent_socket)
  agent_name="the SSH agent"; case "$sock" in *1password*) agent_name="1Password" ;; esac
  if keys_ready "$sock"; then log "The SSH agent has keys."
  else
    log "The SSH agent has no keys: $sock"
    notify "Unlock $agent_name so Herdr can reach $(jq -r '.login | join(", ")' <<<"$machines")."
  fi
fi

# ---- 3. Sessions ---------------------------------------------------------------------------
self_pid=$(find_self)
self_session=""; [ -n "$self_pid" ] && self_session=$(jq -r .sessionId "$(session_file "$self_pid")" 2>/dev/null)

# Every live local terminal: its address, whether it sits at a shell, and its space and tab.
terminal_facts() {
  local t
  for t in $(hc ls 2>/dev/null | jq -r '.terminals[] | select(.state == "live") | .address'); do
    hc get "$t" 2>/dev/null | jq -c --arg t "$t" '
      ((.foreground.argv[0] // "") | sub("^.*/"; "") | ltrimstr("-")) as $p
      | {address: $t, shell: ($p | IN("zsh", "bash", "sh", "fish", "dash", "ksh", "nu")),
         space: .labels["herdr.space"], tab: .labels["herdr.tab"]}' || true
  done | jq -s .
}
# The ids of the sessions running now, in every account.
open_sessions() {
  local d f pid
  while IFS= read -r d; do
    for f in "$d"/*.json; do
      [ -e "$f" ] || continue
      pid=$(jq -r .pid "$f" 2>/dev/null) || continue
      kill -0 "$pid" 2>/dev/null && jq -r .sessionId "$f"
    done
  done < <(session_dirs)
}
session_running() { open_sessions | grep -qx "$1"; }
# at_shell and back are called through wait_until.
# shellcheck disable=SC2329
at_shell() { # terminal
  hc get "$1" 2>/dev/null | jq -e '((.foreground.argv[0] // "") | sub("^.*/"; "") | ltrimstr("-"))
    | IN("zsh", "bash", "sh", "fish", "dash", "ksh", "nu")' >/dev/null
}
# shellcheck disable=SC2329
back() { claude_back "$1"; }
wait_until() { # seconds, command...
  local end=$((SECONDS + $1)); shift
  while [ $SECONDS -lt $end ]; do "$@" && return 0; sleep 2; done
  return 1
}
live_terminals() { hc ls 2>/dev/null | jq -r '.terminals[] | .address' | sort; }
# The first terminal that is live now and was not before. Arguments: the list from before.
new_terminal() { comm -13 <(echo "$1") <(live_terminals) | head -1; }

if [ ! -s "$list" ]; then
  log "No session list at $list. snapshot.sh writes it; install.sh runs it every few minutes."
  decisions='[]'
else
  spaces=$(app ls 2>/dev/null | jq -c '[.spaces[] | {id, name}]' 2>/dev/null) || spaces=null
  [ -n "$spaces" ] || spaces=null
  transcripts=$(jq -c '.sessions[] | [.sessionId, .configDir]' "$list" | while IFS= read -r p; do
      sid=$(jq -r '.[0]' <<<"$p"); conf=$(jq -r '.[1]' <<<"$p")
      w=$(transcript_written "$conf" "$sid")
      jq -nc --arg s "$sid" --arg w "$w" '{($s): (if $w == "" then null else ($w | tonumber) end)}'
    done | jq -s 'add // {}')
  folders=$(jq -r '.sessions[].cwd' "$list" | sort -u | while IFS= read -r d; do
      jq -nc --arg d "$d" --argjson e "$([ -d "$d" ] && echo true || echo false)" '{($d): $e}'
    done | jq -s 'add // {}')
  facts=$(jq -n --argjson now "$(date +%s)" --argjson terminals "$(terminal_facts)" --argjson spaces "$spaces" \
    --argjson open "$(open_sessions | jq -R . | jq -s .)" --argjson transcripts "$transcripts" \
    --argjson folders "$folders" --arg selfTerminal "${HC_TERMINAL_ID:-}" --arg selfSession "$self_session" \
    --argjson allowStale "$allow_stale" \
    '{now: $now, terminals: $terminals, spaces: $spaces, open: $open, transcripts: $transcripts, folders: $folders,
      selfTerminal: (if $selfTerminal == "" then null else $selfTerminal end),
      selfSession: (if $selfSession == "" then null else $selfSession end), allowStale: $allowStale}')
  # A list jq cannot read, or a step here that fails, stops the restore before it types
  # anything. The result keeps herdr false, so the restore for this boot stays pending
  # and the snapshot keeps the list.
  if [ -z "$facts" ] || ! decisions=$(jq -c --argjson facts "$facts" -f "$here/choose.jq" "$list") \
    || ! jq -e 'type == "array"' <<<"$decisions" >/dev/null 2>&1; then
    log "FAILED: could not decide what to restore from $list."
    write_result false false "Could not read $list or decide what to restore from it, so nothing was restored. The list is kept; fix it and run restore.sh --force."
    [ "$dry" = 1 ] || notify "The restore could not read its session list, so nothing was restored. See $result_md."
    exit 1
  fi
  log "List recorded $(jq -r '.recordedAt | strflocaltime("%d %b %H:%M")' "$list") with $(jq '.sessions | length' "$list") sessions."
fi

# Opens the terminal a decision asks for and prints its address.
open_target() { # decision
  local kind before t cwd name space
  kind=$(jq -r .target.kind <<<"$1"); cwd=$(jq -r .cwd <<<"$1")
  case "$kind" in
    terminal) jq -r .target.address <<<"$1"; return ;;
  esac
  before=$(live_terminals)
  case "$kind" in
    tab)
      app "do" tab.new "$(jq -c --arg cwd "$cwd" '{space: .target.space, folder: $cwd, focus: false}
        + (if .target.name then {name: .target.name} else {} end)' <<<"$1")" >/dev/null || return 1 ;;
    space)
      name=$(jq -r .target.name <<<"$1")
      app "do" space.new "$(jq -nc --arg n "$name" --arg cwd "$cwd" '{name: $n, folder: $cwd, focus: false}')" >/dev/null || return 1 ;;
    detached)
      # No Herdr window to make a tab in: a kept shell terminal, labelled with its space.
      local labels=(); space=$(jq -r '.target.space // ""' <<<"$1")
      [ -n "$space" ] && labels=(--label "herdr.space=$space")
      t=$(hc_raw run --bg --json --keep --no-parent --outlive-parent --no-notify --cwd "$cwd" \
            ${labels[@]+"${labels[@]}"} 2>/dev/null | jq -r '.address // empty')
      [ -n "$t" ] && { echo "$t"; return; }
      return 1 ;;
  esac
  local end=$((SECONDS + 20))
  while [ $SECONDS -lt $end ]; do
    t=$(new_terminal "$before"); [ -n "$t" ] && { echo "$t"; return; }
    sleep 1
  done
  return 1
}

where_text() { # decision
  jq -r '.target as $t | if $t.kind == "terminal" then "its terminal \($t.address)" + (if $t.address != .terminal then " (was \(.terminal))" else "" end)
    elif $t.kind == "tab" then "a new tab in space \(.spaceName // $t.space)"
    elif $t.kind == "space" then "a new space \($t.name)"
    else "a new terminal with no tab (the Herdr app does not answer)" end' <<<"$1"
}

while IFS= read -r d; do
  [ -n "$d" ] || continue
  label=$(jq -r '.label // .sessionId' <<<"$d"); sid=$(jq -r .sessionId <<<"$d"); action=$(jq -r .action <<<"$d")
  reason=$(jq -r '.reason // ""' <<<"$d")
  case "$action" in
    running) log "[$label] $reason"; add_session "$label" "$sid" "already running" "" "$reason"; continue ;;
    skip) log "[$label] skipped: $reason"; add_session "$label" "$sid" "skipped" "" "$reason"; continue ;;
  esac
  tr=$([ "$action" = resume ] && echo true || echo false)
  argv=(); while IFS= read -r a; do argv+=("$a"); done < <(jq -r '.launch[]' <<<"$d")
  cmd=$(launch_cmd "$(jq -r .cwd <<<"$d")" "$sid" "$tr" "$(jq -r '.configEnv // ""' <<<"$d")" "${argv[@]}")
  where=$(where_text "$d")
  if [ "$dry" = 1 ]; then
    outcome=$([ "$tr" = true ] && echo "would resume" || echo "would start fresh")
    log "[$label] $outcome in $where"
    [ -n "$reason" ] && log "[$label] $reason"
    log "[$label] would send: $cmd"
    add_session "$label" "$sid" "$outcome" "$(jq -r '.target.address // ""' <<<"$d")" "in $where"
    continue
  fi
  # Checked again just before typing: the session may have come back since the plan.
  if session_running "$sid"; then
    add_session "$label" "$sid" "already running" "" "started while the restore ran"; continue
  fi
  log "[$label] opening $where"
  if ! t=$(open_target "$d"); then
    log "[$label] FAILED: could not open $where"
    add_session "$label" "$sid" "failed" "" "could not open $where"; continue
  fi
  if ! wait_until 30 at_shell "$t"; then
    log "[$label] FAILED: $t is not at a shell"
    add_session "$label" "$sid" "failed" "$t" "terminal $t is not at a shell"; continue
  fi
  sleep 1
  log "[$label] sending to $t: $cmd"
  if ! hc_raw send "$t" "$cmd" >/dev/null; then
    add_session "$label" "$sid" "failed" "$t" "could not send the launch line"; continue
  fi
  if wait_until 90 back "$t"; then
    log "[$label] back in $t"
    add_session "$label" "$sid" "$([ "$tr" = true ] && echo restarted || echo "started fresh")" "$t" "in $where"
  else
    log "[$label] FAILED: $t did not report claude-code within 90 s"
    add_session "$label" "$sid" "failed" "$t" "sent the launch line, but $t did not report claude-code within 90 s"
  fi
done < <(jq -c '.[]' <<<"$decisions")

# The snapshot may write a new list from here on.
[ "$dry" = 1 ] || write_result true false "Machines are still being reconnected."

# ---- 4. Machines ---------------------------------------------------------------------------
note=""
if [ ${#login[@]} -gt 0 ]; then
  if [ "$dry" = 1 ]; then
    keys_ready "$sock" && have="has keys" || have="has no keys, so a real run would ask to unlock $agent_name and wait up to ${key_wait}s"
    log "The SSH agent $have."
    for m in "${login[@]}"; do
      log "[$m] would log in: script -q /dev/null hc machine login $m"
      add_machine "$m" "would reconnect" "needs_login now"
    done
  else
    end=$((SECONDS + key_wait))
    until keys_ready "$sock" || [ $SECONDS -ge $end ]; do sleep 10; done
    keys=true; keys_ready "$sock" || keys=false
    [ "$keys" = true ] || note="$agent_name offered no keys within ${key_wait}s. Herdr retries each machine by itself, up to every 10 minutes, once it does."
    for m in "${login[@]}"; do
      # Each outcome comes from the machine's state now: Herdr can reconnect one during the wait.
      state=$(machine_state "$m")
      case "$state" in
        connected|connecting) add_machine "$m" "already connected" "Herdr reconnected it by itself ($state)"; continue ;;
        needs_login) ;;
        *) add_machine "$m" "not reconnected" "${state:-no longer listed by hc machine ls}"; continue ;;
      esac
      if [ "$keys" = false ]; then
        add_machine "$m" "not reconnected" "no keys in the SSH agent"; continue
      fi
      # hc machine login refuses without a terminal; script(1) gives it one. Its input is
      # empty, so a password prompt gets end-of-file and fails instead of waiting.
      # perl's alarm ends it after 60 s; macOS before 26 has no timeout(1).
      out=$(perl -e 'alarm shift; exec @ARGV' 60 script -q /dev/null hc machine login "$m" </dev/null 2>&1 | tr -d '\r' | tail -5)
      state=$(machine_state "$m")
      case "$state" in
        connected|connecting) log "[$m] $state"; add_machine "$m" "reconnected" "$state" ;;
        *) log "[$m] FAILED: ${state:-not listed}: $out"; add_machine "$m" "failed" "${state:-not listed} after hc machine login: $(tr '\n' ' ' <<<"$out")" ;;
      esac
    done
  fi
fi

# ---- 5. Result -----------------------------------------------------------------------------
write_result true true "$note"
if [ "$dry" = 0 ]; then
  log "Wrote $result_md"
  notify "$(jq -r --arg mode summary -f "$here/render.jq" <<<"$RESULT")"
fi
exit 0
