#!/usr/bin/env bash
# shape.sh — print the keys and types of a JSON file, never its values.
#
# A brief for design or code work often needs the layout of a private file
# (a finance report, a day config) and none of its figures. This prints
# objects with their keys, arrays as their first element's shape, and every
# value as its type: "string", "number", "boolean" or "null". Keys are
# printed as they are, so an object keyed by names shows those names.
#
#   shape.sh <file.json>
#   shape.sh <file.md>      # reads the first ```json block of a Markdown file
#
# On another machine, run it there, so the file never leaves it:
#   hc exec --on <machine> zsh -lc '$(ls -d ~/.claude/plugins/cache/*/commander/*/scripts | sort -V | tail -1)/shape.sh <path>'
set -euo pipefail

if [ $# -ne 1 ] || [ ! -f "$1" ]; then
  echo "usage: shape.sh <file.json|file.md>" >&2
  exit 2
fi

filter='def shape:
  if type == "object" then with_entries(.value |= shape)
  elif type == "array" then (if length == 0 then [] else [.[0] | shape] end)
  else type end;
shape'

case "$1" in
  *.md)
    awk '/^```json[[:space:]]*$/ {on=1; next} on && /^```/ {exit} on {print}' "$1" | jq "$filter"
    ;;
  *)
    jq "$filter" "$1"
    ;;
esac
