#!/usr/bin/env bash
# Unloads and removes the launchd jobs that install.sh wrote, and the launcher.
# The session list and the last restore stay in ~/.claude/commander.
# Usage: uninstall.sh [--dry-run]
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../../restart/scripts/lib.sh
. "$here/../../restart/scripts/lib.sh"

dry=0
[ "${1:-}" = --dry-run ] && dry=1
prefix="${COMMANDER_LAUNCHD_PREFIX:-com.lekman}"
agents="${LAUNCH_AGENTS_DIR:-$HOME/Library/LaunchAgents}"
domain="gui/$(id -u)"

for label in "$prefix.commander-snapshot" "$prefix.commander-restore"; do
  file="$agents/$label.plist"
  if [ "$dry" = 1 ]; then echo "Would unload $label and remove $file"; continue; fi
  [ -n "${COMMANDER_NO_LAUNCHCTL:-}" ] || launchctl bootout "$domain/$label" 2>/dev/null || true
  rm -f "$file"
  echo "Removed $label"
done
if [ "$dry" = 1 ]; then echo "Would remove $COMMANDER_HOME/bin/restore-run.sh"; exit 0; fi
rm -f "$COMMANDER_HOME/bin/restore-run.sh"
echo "Kept $COMMANDER_HOME/last-sessions.json and last-restore.md."
