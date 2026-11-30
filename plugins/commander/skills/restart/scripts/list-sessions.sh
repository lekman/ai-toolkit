#!/usr/bin/env bash
# Lists open Claude Code sessions as a table, aligned with column(1), from ~/.claude/sessions/*.json.
# Every account's ~/.claude*/sessions is read. A session is open when its pid is alive. Files of dead pids are skipped.
# The session that runs this script is marked with "*" after its pid.
# NAMED is "yes" when the session has a name from --name or /rename.
# RC is "yes" when Remote Control is on, from --remote-control or /remote-control.
# STATUS is the session file's status (idle, busy, waiting).
# STATE is Herdr's state for the session's terminal (idle, done, working, blocked).
# TERMINAL is the Herdr terminal that holds the session, or "-" when there is none.
# ACCOUNT is the Claude account folder (CLAUDE_CONFIG_DIR) whose sessions/ holds the session.
set -euo pipefail
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

# The notes stay outside the table, so column(1) does not size a column to them.
herdr_available || echo "Herdr is not available on this machine: hc is missing or its core does not answer."

installed=$(claude --version 2>/dev/null | awk '{print $1}')
rows=$(collect_sessions)

{
printf 'PID\tNAME\tNAMED\tRC\tSTATUS\tSTATE\tSOURCE\tTERMINAL\tACCOUNT\tVERSION\tSTARTED\tCWD\n'
if [ -n "$rows" ]; then
  jq -r '
    def yn: if . then "yes" else "no" end;
    [(.pid | tostring) + (if .self then "*" else "" end), (.label // "-"), (.named | yn), (.rc | yn),
     .status, (.state // "-"), .entrypoint, (.terminal // "-"), .account, .version, .file, .cwd] | @tsv' <<<"$rows" \
    | while IFS=$'\t' read -r pid name named rc status state src term account ver file cwd; do
        epoch=$(jq -r '.startedAt / 1000 | floor' "$file")
        # BSD date takes -r <seconds>; GNU date takes -d @<seconds>.
        started=$(date -r "$epoch" '+%d %b %H:%M' 2>/dev/null || date -d "@$epoch" '+%d %b %H:%M')
        printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
          "$pid" "$name" "$named" "$rc" "$status" "$state" "$src" "$term" "$account" "$ver" "$started" "$cwd"
      done
fi
} | column -t -s $'\t'

count=0; outdated=0
if [ -n "$rows" ]; then
  count=$(jq -s 'length' <<<"$rows")
  [ -z "$installed" ] || outdated=$(jq -s --arg v "$installed" 'map(select(.version != $v)) | length' <<<"$rows")
fi
echo
echo "Open sessions: $count (* = this session). Installed version: ${installed:-unknown}. Running an older version: $outdated."
