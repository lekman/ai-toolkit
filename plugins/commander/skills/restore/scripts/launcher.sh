#!/usr/bin/env bash
# Runs one of the restore scripts from the newest commander plugin installed in
# any Claude account's plugin cache. install.sh copies this file to
# ~/.claude/commander/bin/restore-run.sh and launchd calls that copy, so the
# jobs keep working when a plugin update moves the scripts to a new folder.
# Usage: restore-run.sh <script> [arguments]
# COMMANDER_RESTORE_SCRIPTS (set by install.sh in the plist) is used when no
# cache holds the plugin, or always when install.sh ran with --pin.
set -euo pipefail
name="$1"; shift
fallback="${COMMANDER_RESTORE_SCRIPTS:-}"
best=""
if [ "${COMMANDER_RESTORE_PIN:-0}" != 1 ]; then
  # Each candidate as "<version> <folder>", newest version last.
  best=$(for d in "$HOME"/.claude*/plugins/cache/*/commander/*/skills/restore/scripts; do
      [ -x "$d/$name" ] || continue
      v=$(basename "$(dirname "$(dirname "$(dirname "$d")")")")
      printf '%s %s\n' "$v" "$d"
    done | sort -V -k1,1 | tail -1 | cut -d' ' -f2-)
fi
dir="${best:-$fallback}"
[ -n "$dir" ] && [ -x "$dir/$name" ] || { echo "no commander restore scripts found for $name" >&2; exit 1; }
exec "$dir/$name" "$@"
