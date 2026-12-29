#!/usr/bin/env bash
# Records the Claude Code CLI sessions open in Herdr terminals on this machine,
# so the restore can bring them back after a reboot. launchd runs it every few
# minutes (install.sh).
# Usage: snapshot.sh [--out FILE] [--force]
#   --out FILE  where to write the list (default ~/.claude/commander/last-sessions.json)
#   --force     write even when the guard would hold the last list
#
# Per session the list holds what a resume needs: the Herdr terminal, its space
# and tab, the folder, the session id, the name, Remote Control, the account
# folder, the argv and the launch argv (restart/scripts/launch.jq).
#
# Just after a boot most sessions are gone. Until the restore for this boot has
# run, a new list replaces the last one only when it still holds all of its
# sessions (guard.jq). When a write drops sessions, the old list is kept beside
# it as last-sessions.previous.json.
# The last list is also kept when Herdr does not answer or one of its terminals
# cannot be read, so a session is never dropped because it was not seen.
# One snapshot runs at a time; another that finds the lock held stops.
# Prints a line only when the list of sessions changes, the guard holds it, or
# the snapshot fails. Exits 1 when it cannot read the terminals or write the list.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
restart="$here/../../restart/scripts"
# shellcheck source=../../restart/scripts/lib.sh
. "$restart/lib.sh"

out="$COMMANDER_HOME/last-sessions.json"; force=false
while [ $# -gt 0 ]; do
  case "$1" in
    --out) out="$2"; shift 2 ;;
    --force) force=true; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }
stamp() { date '+%d %b %H:%M:%S'; }

# Without Herdr there are no terminals to record, and an empty list must not
# replace a good one.
if ! herdr_available; then
  echo "$(stamp)  Herdr is not available; the last list is kept."
  exit 0
fi

# One snapshot at a time, from the capture to the rename, so an older capture
# cannot replace a newer list. A lock left by a process that died is taken over.
mkdir -p "$(dirname "$out")" "$COMMANDER_HOME"
lock="$COMMANDER_HOME/snapshot.lock"
if ! mkdir "$lock" 2>/dev/null; then
  holder=$(cat "$lock/pid" 2>/dev/null || true)
  # A lock with no pid that is under a minute old is still being set up by
  # another snapshot. An older one was left by a run that died.
  if [ -z "$holder" ] && [ -n "$(find "$lock" -maxdepth 0 -mmin -1 2>/dev/null)" ]; then
    echo "$(stamp)  Another snapshot is starting; this one stops."
    exit 0
  fi
  if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then
    echo "$(stamp)  Another snapshot runs (pid $holder); this one stops."
    exit 0
  fi
  rm -rf "$lock"
  mkdir "$lock" || exit 1
fi
trap 'rm -rf "$lock"; rm -f "${tmp:-}"' EXIT
echo $$ >"$lock/pid"

boot=$(boot_time)
[ -n "$boot" ] || { echo "cannot read the boot time" >&2; exit 1; }
if ! sessions=$(COMMANDER_COLLECT_STRICT=1 collect_sessions); then
  echo "$(stamp)  Could not read every Herdr terminal; the last list is kept." >&2
  exit 1
fi
new=$(jq -s -L "$restart" --argjson now "$(date +%s)" --argjson boot "$boot" -f "$here/record.jq" <<<"$sessions")

old=null
[ -s "$out" ] && old=$(jq -c . "$out" 2>/dev/null || echo null)
restored=null
result="$COMMANDER_HOME/last-restore.json"
[ -s "$result" ] && restored=$(jq 'if .herdr then .bootTime else null end' "$result" 2>/dev/null || echo null)

decision=$(jq -n --argjson old "$old" --argjson new "$new" --argjson restored "$restored" \
  --argjson force "$force" -f "$here/guard.jq")

if [ "$(jq -r .write <<<"$decision")" != true ]; then
  echo "$(stamp)  Held the last list: $(jq -r .reason <<<"$decision")."
  exit 0
fi

if [ "$(jq -r .keepPrevious <<<"$decision")" = true ]; then
  cp "$out" "${out%.json}.previous.json" || { echo "$(stamp)  Could not keep the last list as ${out%.json}.previous.json; nothing written." >&2; exit 1; }
fi
tmp="$out.tmp.$$"
if ! jq . <<<"$new" >"$tmp" || ! mv "$tmp" "$out"; then
  echo "$(stamp)  Could not write $out; the last list is kept." >&2
  exit 1
fi

if [ "$(jq -r .changed <<<"$decision")" = true ]; then
  echo "$(stamp)  Recorded $(jq '.sessions | length' <<<"$new") sessions ($(jq -r .reason <<<"$decision")):" \
    "$(jq -r '[.sessions[] | .label // .sessionId] | join(", ")' <<<"$new")"
fi
