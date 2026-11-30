#!/usr/bin/env bash
# The keep list: the sessions a restart keeps on this machine, in
# ~/.claude/commander/restart.json as {"keep": ["Acme", "Globex"]}.
# Usage:
#   keep.sh show          print the list, one name per line; exit 1 when there is no file
#   keep.sh suggest       print the open sessions worth keeping, best first, as
#                         NAME<tab>REASON. A session in a Herdr terminal with a name
#                         set by --name or /rename ranks first, then Remote Control on.
#   keep.sh write A,B     write the list (replaces the file)
set -euo pipefail
command -v jq >/dev/null || { echo "jq is required" >&2; exit 1; }
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

case "${1:-}" in
  show)
    [ -f "$KEEP_FILE" ] || { echo "No keep list at $KEEP_FILE." >&2; exit 1; }
    jq -r '.keep[]' "$KEEP_FILE"
    ;;
  suggest)
    collect_sessions | jq -s -r '
      map(select(.label != null)
        | . + {score: ((if .terminal != null and .named then 2 else 0 end) + (if .rc then 1 else 0 end))})
      | map(select(.score > 0))
      | group_by(.label | ascii_downcase) | map(max_by(.score))
      | sort_by(-.score, .label)
      | .[]
      | [.label,
         ([if .terminal != null then "Herdr \(.terminal)" else empty end,
           if .named then "named" else empty end,
           if .rc then "Remote Control" else empty end] | join(", "))]
      | @tsv'
    ;;
  write)
    [ -n "${2:-}" ] || { echo "usage: keep.sh write Name,Name" >&2; exit 2; }
    mkdir -p "$COMMANDER_HOME"
    jq -n --arg names "$2" '{keep: ($names | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != "")))}' >"$KEEP_FILE"
    echo "Wrote $KEEP_FILE:"
    jq -r '.keep[]' "$KEEP_FILE"
    ;;
  *)
    echo "usage: keep.sh show | suggest | write Name,Name" >&2; exit 2
    ;;
esac
