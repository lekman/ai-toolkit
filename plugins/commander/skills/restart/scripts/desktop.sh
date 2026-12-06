#!/usr/bin/env bash
# Quits and reopens every running Claude desktop app, so its MCP servers and plugins load again.
# Usage: desktop.sh [--dry-run]
# macOS only. An app is any Claude*.app in /Applications or ~/Applications. Its main process
# is <app>/Contents/MacOS/Claude; the script sends that process SIGTERM, waits for it to
# exit, then reopens the app with `open -a`. An app whose bundle executable is a launcher
# (Claude 2.app runs duplex-launcher) starts its own Claude with its own --user-data-dir.
# An app that is not running stays closed. An app that the calling process runs inside is
# skipped, because quitting it would end this script.
# Processes are matched by executable path only, so no command line is printed.
# Quitting an app interrupts its open chats; the operator opts in to this step.
set -uo pipefail

dry=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
log() { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*"; }
[ "$(uname -s)" = Darwin ] || { log "desktop: not macOS, no desktop apps to restart"; exit 0; }

fail=0
# The pid of the app's main process, matched on the executable path that ps reports.
main_pid() { ps -axo pid=,comm= | awk -v exe="$1/Contents/MacOS/Claude" '{p=$1; sub(/^ *[0-9]+ /, ""); if ($0 == exe) {print p; exit}}'; }
# True when pid $1 is this script or one of its parents.
is_ancestor() {
  local p=$$
  while [ "${p:-1}" -gt 1 ]; do
    [ "$p" = "$1" ] && return 0
    p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
  done
  return 1
}

for app in /Applications/Claude*.app "$HOME"/Applications/Claude*.app; do
  # A desktop app has Contents/MacOS/Claude as a real file. "Claude Code URL Handler" holds
  # a claude symlink there, which the case-insensitive file system also matches.
  [ -f "$app/Contents/MacOS/Claude" ] && [ ! -L "$app/Contents/MacOS/Claude" ] || continue
  name=$(basename "$app" .app)
  pid=$(main_pid "$app")
  if [ -z "$pid" ]; then log "desktop: $name is not running, left closed"; continue; fi
  if is_ancestor "$pid"; then log "desktop: skipped $name: this run is inside it"; continue; fi
  if [ "$dry" = 1 ]; then log "desktop: would quit $name (pid $pid) with SIGTERM and open it again"; continue; fi
  log "desktop: quitting $name (pid $pid)"
  kill -TERM "$pid" 2>/dev/null
  end=$((SECONDS + 30))
  while kill -0 "$pid" 2>/dev/null && [ $SECONDS -lt $end ]; do sleep 1; done
  if kill -0 "$pid" 2>/dev/null; then log "PROBLEM: $name (pid $pid) did not quit within 30 s; left as it is"; fail=1; continue; fi
  open -a "$app" || { log "PROBLEM: could not open $name again"; fail=1; continue; }
  end=$((SECONDS + 30)); new=""
  while [ -z "$new" ] && [ $SECONDS -lt $end ]; do sleep 1; new=$(main_pid "$app"); done
  if [ -n "$new" ]; then log "desktop: $name is open again (pid $new)"
  else log "PROBLEM: $name did not start within 30 s after open -a"; fail=1; fi
done
exit "$fail"
