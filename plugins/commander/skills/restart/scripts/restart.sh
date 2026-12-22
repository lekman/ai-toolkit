#!/usr/bin/env bash
# Runs a restart plan made by plan.sh.
# Usage: restart.sh [--dry-run] [--plan FILE]
# Order: stop the sessions marked "stop", then for each "restart" session (the session that
# runs this script last) exit claude in its Herdr terminal, wait for the shell, start claude
# again in the same folder with the plan's launch argv (plus --resume when a transcript exists),
# and wait until Herdr reports it as claude-code again.
# A session is ready to restart when Herdr reports it "idle" or "done" ("done" is a finished
# turn nobody has looked at). Without --idle-only in the plan, a working session is waited
# for, up to 600 s. With it, a session that has started working since the plan is skipped.
# A Commander session restarts after every other session, and before the session that runs this.
# Every launch line starts with env -u CLAUDE_CODE_CHILD_SESSION: a claude that inherits that
# variable from another Claude session writes no session file and no transcript.
# When /exit opens "Background work is running" (a scheduled task or a background command),
# the plan's backgroundWork decides: skip (default) presses Esc and leaves the session running;
# stop chooses "1. Exit and stop tasks". "Move to background" is never chosen: it keeps the old
# session running, and the resume would open a second copy of it.
# A session the plan marks "fresh" (plan.sh --fresh-prompt) starts with no --resume and with the
# plan's prompt as its first message, and /exit always stops its background work. When the new
# session is not up after 90 s, the old conversation is resumed in the same terminal, but only
# when it has a transcript and the terminal's foreground program is a shell. Otherwise the log
# gives the command for a person to run.
# A terminal that was started with claude as its program ends when /exit ends the session. The
# session then starts again in a new kept shell terminal, in the same folder and Herdr space.
# While a session starts, the "Code Mode (experimental)" prompt is answered with Esc, which is
# its own default, "No, start without it".
# A real run that stops or restarts the session that starts it must go through run-detached.sh.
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
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

log() { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail=0
bad() { log "PROBLEM: $*"; fail=1; }

# The background auto-updater can switch Claude Code to a new version in the
# middle of a run. Sessions restarted before the switch then come back one
# version behind and show "Restart to update" again. Updating first means every
# session restarts on the same version.
if [ "$dry" = 0 ]; then
  claude update >/dev/null 2>&1 || log "claude update failed; restarting on the installed version"
fi
installed=$(claude --version 2>/dev/null | awk '{print $1}')
idle_only=$(jq -r '.idleOnly // false' "$plan")
background=$(jq -r '.backgroundWork // "skip"' "$plan")
term_pid()   { hc get "$1" 2>/dev/null | jq -r '.foreground.pid // empty'; }
term_state() { hc get "$1" 2>/dev/null | jq -r '.status.state // empty'; }
file_status() { jq -r '.status' "$(session_file "$1")" 2>/dev/null; }
# Not working: Herdr says idle or done, and the session file says idle.
# The session that started the run is the exception: its session file says
# "shell" because run-detached.sh, which it started, is still running.
ready() { # terminal, pid, self (true or false)
  case "$(term_state "$1")" in idle|done) ;; *) return 1 ;; esac
  case "$(file_status "$2")" in
    idle) return 0 ;;
    shell) [ "${3:-false}" = true ] ;;
    *) return 1 ;;
  esac
}
wait_for() { # seconds, description, command...
  local t="$1" what="$2"; shift 2
  local end=$((SECONDS + t))
  while [ $SECONDS -lt $end ]; do "$@" && return 0; sleep 2; done
  bad "timed out after ${t}s: $what"; return 1
}
# The next three are called through wait_for.
# shellcheck disable=SC2329
gone() { ! kill -0 "$1" 2>/dev/null; }
# shellcheck disable=SC2329
at_shell() { ! hc get "$1" 2>/dev/null | jq -e '.foreground.argv[0] // "" | test("(^|/)claude$")' >/dev/null && gone "$2"; }
# The foreground program is a shell, by name. Text is typed only into a shell.
shell_prompt() {
  hc get "$1" 2>/dev/null | jq -e '((.foreground.argv[0] // "") | sub("^.*/"; "") | ltrimstr("-"))
    | IN("zsh", "bash", "sh", "fish", "dash", "ksh", "nu")' >/dev/null
}
# shellcheck disable=SC2329
background_dialog() { hc read "$1" 2>/dev/null | background_dialog_open; }
# shellcheck disable=SC2329
# The session file must say idle too: the screen alone can hide a turn that is still running.
held_by_background() { [ "$(file_status "$2")" = idle ] && hc read "$1" 2>/dev/null | background_only; }
# shellcheck disable=SC2329
# The session that started the run is left out: its own run counts as background work.
ready_or_held() { ready "$@" || { [ "${3:-false}" != true ] && held_by_background "$1" "$2"; }; }
# At the shell, or the background-work dialog is open: either ends the wait after /exit.
# shellcheck disable=SC2329
exited_or_asked() { at_shell "$1" "$2" || background_dialog "$1"; }
# shellcheck disable=SC2329
back() { claude_back "$1"; }
# The terminal ends with its session: it is not kept, and its program is not an interactive
# shell. A shell that was given a command (-c, -lc) or a script ends with it. A terminal
# whose program Herdr does not give is not predicted to end.
ends_with_session() {
  hc get "$1" 2>/dev/null | jq -e '
    (.argv // []) as $a
    | (($a[0] // "") | sub("^.*/"; "") | ltrimstr("-")
       | IN("zsh", "bash", "sh", "fish", "dash", "ksh", "nu")) as $shell
    | ($a[1:] | all(.[]; startswith("-") and (test("^-[a-zA-Z]*c") | not))) as $interactive
    | (.keep != true) and ($a | length > 0) and (($shell and $interactive) | not)' >/dev/null
}

log "Plan: $plan  (dry run: $dry, idle only: $idle_only, background work: $background)  installed claude: $installed"
self_affected=$(jq '[.sessions[] | select(.self and (.action | IN("restart", "stop")))] | length' "$plan")
if [ "$dry" = 0 ] && [ "$self_affected" -gt 0 ] && [ "${RESTART_DETACHED:-}" != 1 ]; then
  echo "This run stops or restarts the session that starts it. Use run-detached.sh." >&2; exit 1
fi

while IFS=$'\t' read -r label state status why; do
  if [ "$why" = working ]; then log "skipped: $label is working (Herdr state $state, session status $status)"
  else log "skipped: $label, $why"; fi
done < <(jq -r '.sessions[] | select(.action == "skip") | [(.label // "-"), (.state // "-"), .status, (.reason // "-")] | @tsv' "$plan")

while IFS=$'\t' read -r label src term why; do
  where=$([ "$term" = - ] && echo "not in Herdr" || echo "Herdr $term")
  [ "$why" = - ] && why="" || why=", $why"
  log "left running: $label ($src, $where$why)"
done < <(jq -r '.sessions[] | select(.action == "leave") | [(.label // "-"), .entrypoint, (.terminal // "-"), (.reason // "-")] | @tsv' "$plan")

# Step A: sessions to stop, the current session last.
while IFS=$'\t' read -r pid sid label; do
  # The plan file can be old and a pid reused, so the pid must still hold the planned session.
  f=$(session_file "$pid")
  if [ -z "$f" ] || [ "$(jq -r '.sessionId' "$f" 2>/dev/null)" != "$sid" ]; then
    if [ "$dry" = 1 ]; then bad "pid $pid ($label) no longer holds its session; make the plan again"
    else log "skipped: pid $pid ($label) no longer holds its session; the plan is out of date"; fi
  elif [ "$dry" = 1 ]; then
    if kill -0 "$pid" 2>/dev/null; then log "would stop: $label (pid $pid) with SIGTERM"; else bad "pid $pid ($label) is not running"; fi
  elif [ "$idle_only" = true ] && [ "$(file_status "$pid")" != idle ]; then
    log "skipped: $label (pid $pid) started working since the plan"
  else
    log "stopping: $label (pid $pid)"
    kill -TERM "$pid" 2>/dev/null
    wait_for 15 "pid $pid to exit" gone "$pid" && log "stopped: $label"
  fi
done < <(jq -r '[.sessions[] | select(.action == "stop")] | sort_by(.self) | .[] | [.pid, .sessionId, (.label // "-")] | @tsv' "$plan")

# Step B: sessions to restart, the current session last.
while IFS= read -r s; do
  label=$(jq -r '.label // "-"' <<<"$s"); term=$(jq -r .terminal <<<"$s"); pid=$(jq -r .pid <<<"$s")
  self=$(jq -r '.self // false' <<<"$s")
  sid=$(jq -r .sessionId <<<"$s"); cwd=$(jq -r .cwd <<<"$s"); tr=$(jq -r .transcript <<<"$s")
  conf=$(jq -r '.configEnv // ""' <<<"$s"); account=$(jq -r .account <<<"$s")
  argv=(); while IFS= read -r a; do argv+=("$a"); done < <(jq -r '.launch[]' <<<"$s")
  fresh=$(jq -r '.fresh // false' <<<"$s"); session_background=$background
  resume_cmd=$(launch_cmd "$cwd" "$sid" "$tr" "$conf" "${argv[@]}")
  if [ "$fresh" = true ]; then
    # "--" ends the options, so a flag with an optional value cannot take the prompt.
    cmd=$(launch_cmd "$cwd" "$sid" false "$conf" "${argv[@]}" -- "$(jq -r '.prompt' <<<"$s")")
    session_background=stop
  else
    cmd=$resume_cmd
  fi
  state=$(term_state "$term")

  if [ "$dry" = 1 ]; then
    log "[$label] terminal $term, account $account, now pid $(term_pid "$term"), Herdr state ${state:-unknown}"
    holds_session "$(term_pid "$term")" "$pid" || bad "[$label] terminal $term no longer holds pid $pid"
    [ -d "$cwd" ] || bad "[$label] folder $cwd does not exist"
    if ready "$term" "$pid" "$self"; then
      log "[$label] not working, ready to restart"
    elif [ "$idle_only" = true ] && [ "$self" != true ]; then
      log "[$label] working now: a real run would skip it"
    elif [ "$self" != true ] && held_by_background "$term" "$pid"; then
      if [ "$session_background" = stop ]; then log "[$label] turn ended, background work still runs: a real run would stop that work and restart it"
      else log "[$label] turn ended, background work (such as a server) still runs: a real run would skip it at once; --background-work stop ends that work"; fi
    else
      log "[$label] working now: a real run would wait up to 600 s for it to finish"
    fi
    if [ "$fresh" = true ]; then
      log "[$label] fresh start: no --resume, and the boot prompt is the first message"
      [ "$tr" = true ] && log "[$label] if the new session is not up after 90 s and $term is at a shell, would send: $resume_cmd"
    elif [ "$tr" = true ]; then
      log "[$label] transcript last written $(jq -r '.transcriptAt | strflocaltime("%d %b %H:%M")' <<<"$s") ($(jq -r '.transcriptAge / 60 | floor' <<<"$s") min ago), will resume $sid"
    else log "[$label] no transcript, will start fresh"; fi
    log "[$label] would type into $term: /exit and Enter (hc keys)"
    if [ "$session_background" = stop ]; then log "[$label] if /exit asks about background work, would choose \"Exit and stop tasks\""
    else log "[$label] if /exit asks about background work, would press Esc and skip it"; fi
    if ends_with_session "$term"; then
      log "[$label] $term ends when its session exits, so a real run would start a new kept terminal in the same space and send there: $cmd"
    else
      log "[$label] would send to $term: $cmd"
    fi
    continue
  fi

  if ! ready "$term" "$pid" "$self"; then
    # The session that started the run is busy until its turn ends, so wait for it.
    if [ "$idle_only" = true ] && [ "$self" != true ]; then log "[$label] skipped: started working since the plan"; continue; fi
    log "[$label] waiting for $term to finish its turn"
    wait_for 600 "$term to be idle or done" ready_or_held "$term" "$pid" "$self" || continue
    # Its turn has ended, but background work keeps it busy, and waiting longer will not end it.
    if [ "$self" != true ] && ! ready "$term" "$pid" "$self" && [ "$session_background" != stop ]; then
      log "skipped: $label has finished its turn, but background work (such as a server) keeps it busy. Stop that work in the session, or plan with --background-work stop to end it and restart."
      continue
    fi
  fi
  # The wait and the plan both take time, and the keys reach whatever the terminal holds now.
  if ! holds_session "$(term_pid "$term")" "$pid" \
      || [ "$(jq -r '.sessionId' "$(session_file "$pid")" 2>/dev/null)" != "$sid" ]; then
    bad "[$label] skipped: terminal $term no longer holds this session; make the plan again"; continue
  fi
  log "[$label] sending /exit to $term"
  # hc send wraps text in an <hc> tag, so claude would read /exit as a message. hc keys types the keys as they are.
  hc_raw keys "$term" / e x i t enter >/dev/null || { bad "[$label] could not type /exit"; continue; }
  if ! wait_for 60 "$term shell prompt" exited_or_asked "$term" "$pid"; then
    # A dialog this script does not know must not stay open: the next Enter that reaches
    # the terminal would confirm its first choice.
    if hc read "$term" 2>/dev/null | esc_dialog_open; then
      hc_raw keys "$term" esc >/dev/null \
        && log "[$label] /exit opened a dialog this script does not know; pressed Esc, and the session keeps running" \
        || bad "[$label] /exit opened a dialog this script does not know, and Esc could not be pressed: it is still open in $term"
    fi
    log "[$label] the last lines of $term: $(hc read "$term" 2>/dev/null | grep -v '^[[:space:]]*$' | tail -4 | tr '\n' '|')"
    continue
  fi
  if ! at_shell "$term" "$pid"; then
    if ! background_dialog "$term"; then
      # The dialog closed without an exit, for example a person pressed Esc. The launch
      # command must reach a shell, never the old session, so wait briefly and skip.
      wait_for 10 "$term shell prompt after the background-work prompt closed" at_shell "$term" "$pid" \
        || { log "skipped: $label is still running after the background-work prompt closed"; continue; }
    elif [ "$session_background" = stop ]; then
      log "[$label] /exit asks about background work; choosing \"Exit and stop tasks\""
      hc_raw keys "$term" 1 >/dev/null || { bad "[$label] could not answer the background-work prompt"; continue; }
      wait_for 60 "$term shell prompt" at_shell "$term" "$pid" || continue
    else
      hc_raw keys "$term" esc >/dev/null \
        || { bad "[$label] could not press Esc on the background-work prompt, which is still open in $term"; continue; }
      log "skipped: $label has background work running (a scheduled task or a background command), so /exit asked whether to stop it. Pressed Esc; the session keeps running. Plan with --background-work stop to end that work and restart it."
      continue
    fi
  fi
  # The session is gone. Its terminal now shows a shell, or it has ended; give Herdr a moment to say which.
  settled=0
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sleep 1
    if terminal_finished "$term" || shell_prompt "$term"; then settled=1; break; fi
  done
  if [ "$settled" = 0 ]; then
    # Text is typed only into a shell.
    bad "[$label] the session exited, but $term shows neither a shell nor an ended terminal, so nothing was typed. To bring the session back, run: $cmd"
    continue
  fi
  if terminal_finished "$term"; then
    # The terminal was started with claude as its program, so it ended with the session.
    old=$term
    term=$(new_shell_terminal "$cwd" "$(jq -r '.space // ""' <<<"$s")" "$(jq -r '.where // ""' <<<"$s")") \
      || { bad "[$label] $old ended with its session and a new terminal could not be started. To bring the session back, run: $cmd"; continue; }
    log "[$label] $old ended with its session; starting it again in new terminal $term"
    wait_for 30 "$term shell prompt" shell_prompt "$term" \
      || { log "[$label] to bring the session back, run: $cmd"; continue; }
  fi
  log "[$label] starting: $cmd"
  hc_raw send "$term" "$cmd" >/dev/null || { bad "[$label] could not send the launch command to $term. To bring the session back, run: $cmd"; continue; }
  if ! wait_for 90 "$term to report claude-code" back "$term"; then
    # A fresh start that did not come up: bring the old conversation back.
    if [ "$fresh" = true ] && [ "$tr" = true ] && shell_prompt "$term"; then
      log "[$label] the fresh session is not up; resuming the old conversation: $resume_cmd"
      hc_raw send "$term" "$resume_cmd" >/dev/null && wait_for 90 "$term to report claude-code" back "$term" \
        && log "[$label] the old conversation is back in $term"
    elif [ "$fresh" = true ] && [ "$tr" = true ]; then
      log "[$label] $term is not at a shell, so nothing was typed. To bring the old conversation back, end what runs in $term and run: $resume_cmd"
    elif [ "$fresh" = true ]; then
      log "[$label] the old session had no transcript, so there is nothing to resume"
    fi
    continue
  fi
  log "[$label] back in Herdr terminal $term, new pid $(term_pid "$term")"
done < <(jq -c '[.sessions[] | select(.action == "restart")] | sort_by([.self, .commander]) | .[]' "$plan")

# Step C: verify.
if [ "$dry" = 0 ]; then
  now=$(claude --version 2>/dev/null | awk '{print $1}')
  if [ -n "$now" ] && [ -n "$installed" ] && [ "$now" != "$installed" ]; then
    bad "Claude Code changed from $installed to $now during the run. Sessions restarted before the change still run $installed; run the restart again."
  fi
  log "Result:"
  "$(dirname "$0")/list-sessions.sh"
fi
if [ "$fail" = 0 ]; then log "OK"; else log "FINISHED WITH PROBLEMS"; fi
exit "$fail"
