#!/usr/bin/env bash
# Runs a restart plan made by plan.sh.
# Usage: restart.sh [--dry-run] [--plan FILE]
# Order: stop the sessions marked "stop", then for each "restart" session (the session that
# runs this script last) exit claude in its Herdr terminal, wait for the shell, start claude
# again in the same folder with the same arguments (plus --resume when a transcript exists),
# and wait until Herdr reports it as claude-code again.
# A real run must be started through run-detached.sh, because the run ends the session that starts it.
set -uo pipefail

dry=0; plan="${TMPDIR:-/tmp}/restart-plan.json"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry=1; shift ;;
    --plan) plan="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -f "$plan" ] || { echo "no plan at $plan; run plan.sh first" >&2; exit 1; }

# Inside a Herdr terminal, hc send wraps text in an <hc from="tN"> tag. A shell cannot run that line.
# Without the caller variables the text arrives as typed.
hc() { env -u HC_SCOPE -u HC_TERMINAL_ID -u HC_TERMINAL_SOCKET hc "$@"; }

log() { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail=0
bad() { log "PROBLEM: $*"; fail=1; }

installed=$(claude --version 2>/dev/null | awk '{print $1}')
launch_cmd() { # cwd, sessionId, transcript, argv...
  local cwd="$1" sid="$2" tr="$3"; shift 3
  local cmd; cmd="cd $(printf '%q' "$cwd") && $(printf '%q ' "$@")"
  [ "$tr" = true ] && cmd="$cmd--resume $sid"
  echo "$cmd"
}
term_pid()   { hc get "$1" 2>/dev/null | jq -r '.foreground.pid // empty'; }
term_state() { hc get "$1" 2>/dev/null | jq -r '.status.state // empty'; }
term_prog()  { hc get "$1" 2>/dev/null | jq -r '.foreground.argv[0] // empty'; }
wait_for() { # seconds, description, command...
  local t="$1" what="$2"; shift 2
  local end=$((SECONDS + t))
  while [ $SECONDS -lt $end ]; do "$@" && return 0; sleep 2; done
  bad "timed out after ${t}s: $what"; return 1
}

log "Plan: $plan  (dry run: $dry)  installed claude: $installed"
self_in_restart=$(jq '[.sessions[] | select(.self and .action == "restart")] | length' "$plan")
if [ "$dry" = 0 ] && [ "$self_in_restart" -gt 0 ] && [ "${RESTART_DETACHED:-}" != 1 ]; then
  echo "This run restarts the session that starts it. Use run-detached.sh." >&2; exit 1
fi

# Step A: sessions to stop.
while IFS=$'\t' read -r pid label; do
  if [ "$dry" = 1 ]; then
    kill -0 "$pid" 2>/dev/null && log "would stop: $label (pid $pid) with SIGTERM" || bad "pid $pid ($label) is not running"
  else
    log "stopping: $label (pid $pid)"
    kill -TERM "$pid" 2>/dev/null
    wait_for 15 "pid $pid to exit" bash -c "! kill -0 $pid 2>/dev/null" && log "stopped: $label"
  fi
done < <(jq -r '.sessions[] | select(.action == "stop") | [.pid, .label] | @tsv' "$plan")

# Step B: sessions to restart, the current session last.
while IFS= read -r s; do
  label=$(jq -r .label <<<"$s"); term=$(jq -r .terminal <<<"$s"); pid=$(jq -r .pid <<<"$s")
  sid=$(jq -r .sessionId <<<"$s"); cwd=$(jq -r .cwd <<<"$s"); tr=$(jq -r .transcript <<<"$s")
  argv=(); while IFS= read -r a; do argv+=("$a"); done < <(jq -r '.argv as $a | [range(0; $a | length)] | map(select(($a[.] != "--resume") and (. == 0 or $a[. - 1] != "--resume"))) | .[] | $a[.]' <<<"$s")
  cmd=$(launch_cmd "$cwd" "$sid" "$tr" "${argv[@]}")

  if [ "$dry" = 1 ]; then
    log "[$label] terminal $term, now pid $(term_pid "$term"), state $(term_state "$term")"
    [ "$(term_pid "$term")" = "$pid" ] || bad "[$label] terminal $term no longer holds pid $pid"
    [ -d "$cwd" ] || bad "[$label] folder $cwd does not exist"
    [ "$tr" = true ] && log "[$label] transcript found, will resume $sid" || log "[$label] no transcript, will start fresh"
    log "[$label] would type into $term: /exit and Enter (hc keys)"
    log "[$label] would send to $term: $cmd"
    continue
  fi

  log "[$label] waiting for $term to be idle"
  wait_for 600 "$term idle" bash -c "[ \"\$(hc get $term | jq -r '.status.state')\" = idle ]" || continue
  log "[$label] sending /exit to $term"
  # hc send wraps text in an <hc> tag, so claude would read /exit as a message. hc keys types the keys as they are.
  hc keys "$term" / e x i t enter >/dev/null || { bad "[$label] could not type /exit"; continue; }
  wait_for 60 "$term shell prompt" bash -c "[ \"\$(hc get $term | jq -r '.foreground.argv[0]')\" != claude ] && ! kill -0 $pid 2>/dev/null" || continue
  sleep 1
  log "[$label] starting: $cmd"
  hc send "$term" "$cmd" >/dev/null || { bad "[$label] could not send the launch command"; continue; }
  wait_for 90 "$term to report claude-code" bash -c "hc get $term | jq -e '.foreground.argv[0] == \"claude\" and .status.app == \"claude-code\"' >/dev/null" || continue
  log "[$label] back in Herdr terminal $term, new pid $(term_pid "$term")"
done < <(jq -c '[.sessions[] | select(.action == "restart")] | sort_by(.self) | .[]' "$plan")

# Step C: verify.
if [ "$dry" = 0 ]; then
  log "Result:"
  "$(dirname "$0")/list-sessions.sh" | column -t -s $'\t'
fi
[ "$fail" = 0 ] && log "OK" || log "FINISHED WITH PROBLEMS"
exit "$fail"
