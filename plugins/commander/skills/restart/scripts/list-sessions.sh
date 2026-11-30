#!/usr/bin/env bash
# Lists open Claude Code sessions from ~/.claude/sessions/*.json.
# A session is open when its pid is alive. Files of dead pids are skipped.
# The session that runs this script is marked with "*" after its pid.
# TERMINAL is the Herdr terminal that holds the session, or "-" when there is none.
set -euo pipefail

dir="${CLAUDE_SESSIONS_DIR:-$HOME/.claude/sessions}"
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }

# Map pid -> Herdr terminal address.
termmap=$(mktemp); trap 'rm -f "$termmap"' EXIT
if command -v hc >/dev/null 2>&1; then
  for t in $(hc ls 2>/dev/null | jq -r '.terminals[].address' 2>/dev/null); do
    hc get "$t" 2>/dev/null | jq -r --arg t "$t" '[.foreground.pid // empty, $t] | @tsv' >>"$termmap" || true
  done
fi

# Find the pid of the session that runs this script by walking up the process tree.
self=""; p=$$
while [ "$p" -gt 1 ]; do
  if [ -f "$dir/$p.json" ]; then self=$p; break; fi
  p=$(ps -o ppid= -p "$p" | tr -d ' ')
  [ -n "$p" ] || break
done

printf 'PID\tNAME\tSTATUS\tSOURCE\tTERMINAL\tVERSION\tSTARTED\tCWD\n'
count=0; outdated=0
installed=$(claude --version 2>/dev/null | awk '{print $1}')
for f in "$dir"/*.json; do
  [ -e "$f" ] || continue
  pid=$(jq -r '.pid' "$f")
  kill -0 "$pid" 2>/dev/null || continue
  mark=""; [ "$pid" = "$self" ] && mark="*"
  term=$(awk -F'\t' -v p="$pid" '$1==p {print $2}' "$termmap"); term=${term:--}
  started=$(date -r "$(jq -r '.startedAt / 1000 | floor' "$f")" '+%d %b %H:%M')
  ver=$(jq -r '.version' "$f")
  [ -n "$installed" ] && [ "$ver" != "$installed" ] && outdated=$((outdated + 1))
  jq -r --arg mark "$mark" --arg started "$started" --arg term "$term" \
    '[(.pid|tostring) + $mark, .name, .status, .entrypoint, $term, .version, $started, .cwd] | @tsv' "$f"
  count=$((count + 1))
done
echo
echo "Open sessions: $count (* = this session). Installed version: ${installed:-unknown}. Running an older version: $outdated."
