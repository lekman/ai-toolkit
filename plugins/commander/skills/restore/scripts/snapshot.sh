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
# run, a new list replaces one from before the boot only when it still holds
# all of its sessions (guard.jq). When a write drops sessions, the old list is
# kept beside it as last-sessions.previous.json.
# Prints a line only when the list of sessions changes or the guard holds it.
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

boot=$(boot_time)
[ -n "$boot" ] || { echo "cannot read the boot time" >&2; exit 1; }
new=$(collect_sessions | jq -s -L "$restart" --argjson now "$(date +%s)" --argjson boot "$boot" -f "$here/record.jq")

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

mkdir -p "$(dirname "$out")"
if [ "$(jq -r .keepPrevious <<<"$decision")" = true ]; then
  cp "$out" "${out%.json}.previous.json"
fi
tmp="$out.tmp.$$"
jq . <<<"$new" >"$tmp" && mv "$tmp" "$out"

if [ "$(jq -r .changed <<<"$decision")" = true ]; then
  echo "$(stamp)  Recorded $(jq '.sessions | length' <<<"$new") sessions ($(jq -r .reason <<<"$decision")):" \
    "$(jq -r '[.sessions[] | .label // .sessionId] | join(", ")' <<<"$new")"
fi
