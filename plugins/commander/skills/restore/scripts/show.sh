#!/usr/bin/env bash
# Shows the last session list, the last restore and whether the launchd jobs are loaded.
# Usage: show.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../../restart/scripts/lib.sh
. "$here/../../restart/scripts/lib.sh"

list="$COMMANDER_HOME/last-sessions.json"
prefix="${COMMANDER_LAUNCHD_PREFIX:-com.lekman}"

for label in "$prefix.commander-snapshot" "$prefix.commander-restore"; do
  if launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1; then echo "$label: loaded"
  else echo "$label: not loaded (install.sh installs it)"; fi
done
echo

if [ -s "$list" ]; then
  echo "Last list, recorded $(jq -r '.recordedAt | strflocaltime("%d %b %H:%M")' "$list"):"
  jq -r '.sessions[] | [(.label // .sessionId), .terminal, (.where // "-"), .account, .cwd,
    (if .commander then "Commander" else "" end)] | @tsv' "$list" \
    | (printf 'SESSION\tTERMINAL\tWHERE\tACCOUNT\tFOLDER\tNOTE\n'; cat) | column -t -s $'\t'
else
  echo "No session list yet at $list."
fi
echo

if [ -s "$COMMANDER_HOME/last-restore.md" ]; then cat "$COMMANDER_HOME/last-restore.md"
elif [ -s "$COMMANDER_HOME/last-restore.json" ]; then jq -r -f "$here/render.jq" "$COMMANDER_HOME/last-restore.json"
else echo "No restore has run yet."; fi
