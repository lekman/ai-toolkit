#!/usr/bin/env bash
# Upgrades this machine with no hand steps: plugins, then (opt-in) the desktop apps, then the
# idle sessions in Herdr.
# Usage: upgrade.sh [--desktop] [--background-work skip|stop] [--dry-run] [--detach]
# The restart plan is built first, before anything changes, while the caller's own session
# can still be found by walking up the process tree.
#   1. upgrade-plugins.sh: every marketplace, then every installed plugin in its own scope.
#   2. --desktop: desktop.sh quits and reopens the Claude desktop apps, so their MCP servers
#      load again. It interrupts open desktop chats, so it runs only when asked.
#   3. plan.sh --keep all --idle-only, then restart.sh: every idle session in a Herdr
#      terminal restarts; a working session is skipped; nothing is stopped. restart.sh runs
#      `claude update` first.
# --use-plan FILE runs a plan already built; --detach passes its own plan on this way.
# --dry-run changes nothing: it lists the plugins, the apps and the restart plan.
# --detach runs the whole upgrade in its own session, logging to $TMPDIR/upgrade.log. Use it
# when the caller is a session this upgrade restarts, such as Commander on its own machine.
# Each run writes its own plan, ~/.claude/commander/upgrade-plan.XXXXXX, so two runs never
# share one, and removes it when it ends.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
desktop=0; dry=0; detach=0; plan=""; background=skip
args=("$@")
while [ $# -gt 0 ]; do
  case "$1" in
    --desktop) desktop=1; shift ;;
    --dry-run) dry=1; shift ;;
    --detach) detach=1; shift ;;
    --background-work) background="$2"; shift 2 ;;
    --use-plan) plan="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$plan" ]; then
  mkdir -p "$HOME/.claude/commander"
  plan=$(mktemp "$HOME/.claude/commander/upgrade-plan.XXXXXX") || { echo "PROBLEM: could not create a plan file" >&2; exit 1; }
  "$here/plan.sh" --keep all --idle-only --background-work "$background" --out "$plan" || { rm -f "$plan"; echo "PROBLEM: plan.sh failed" >&2; exit 1; }
fi

if [ "$detach" = 1 ]; then
  rest=(--use-plan "$plan"); for a in ${args[@]+"${args[@]}"}; do [ "$a" = --detach ] || rest+=("$a"); done
  log="${TMPDIR:-/tmp}/upgrade.log"; : >"$log"
  RESTART_DETACHED=1 nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' "$here/upgrade.sh" ${rest[@]+"${rest[@]}"} >"$log" 2>&1 </dev/null &
  echo "Started the upgrade (pid $!). Log: $log"
  exit 0
fi

trap 'rm -f "$plan"' EXIT
log() { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*"; }
command -v claude >/dev/null || { log "PROBLEM: claude is not installed on $(hostname -s); nothing to upgrade"; exit 1; }
fail=0
dryflag=(); [ "$dry" = 1 ] && dryflag=(--dry-run)

log "Upgrade on $(hostname -s) (dry run: $dry, desktop apps: $desktop, background work: $background)"
log "Step 1: plugins"
"$here/upgrade-plugins.sh" ${dryflag[@]+"${dryflag[@]}"} || fail=1

if [ "$desktop" = 1 ]; then
  log "Step 2: desktop apps"
  "$here/desktop.sh" ${dryflag[@]+"${dryflag[@]}"} || fail=1
else
  log "Step 2: desktop apps left running (add desktop to restart them)"
fi

log "Step 3: idle sessions"
"$here/restart.sh" ${dryflag[@]+"${dryflag[@]}"} --plan "$plan" || fail=1

if [ "$fail" = 0 ]; then log "UPGRADE OK"; else log "UPGRADE FINISHED WITH PROBLEMS"; fi

# A resumed session gets no prompt. When the upgrade restarted the session that started it,
# such as Commander, tell it to read this log once its prompt is back.
self_term=$(jq -r '[.sessions[] | select(.self and .action == "restart") | .terminal] | first // empty' "$plan")
if [ "$dry" = 0 ] && [ -n "$self_term" ] && [ "${RESTART_DETACHED:-}" = 1 ]; then
  end=$((SECONDS + 120))
  until env -u HC_SCOPE -u HC_TERMINAL_ID -u HC_TERMINAL_SOCKET hc get "$self_term" 2>/dev/null \
      | jq -e '(.foreground.argv[0] // "" | test("(^|/)claude$")) and (.status.state | IN("idle", "done"))' >/dev/null; do
    [ $SECONDS -lt $end ] || { log "PROBLEM: $self_term did not come back within 120 s, so it was not told to read this log"; exit 1; }
    sleep 3
  done
  sent=$(env -u HC_SCOPE -u HC_TERMINAL_ID -u HC_TERMINAL_SOCKET hc send "$self_term" \
    "The upgrade on $(hostname -s) has finished. Read ${TMPDIR:-/tmp}/upgrade.log and report it as /commander:restart's Upgrade section says." 2>&1)
  if jq -e '.started == true' <<<"$sent" >/dev/null 2>&1; then log "told $self_term to read this log"
  else log "PROBLEM: could not tell $self_term to read this log: ${sent:0:200}"; fail=1; fi
fi
exit "$fail"
