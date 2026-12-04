#!/usr/bin/env bash
# find-session.sh — print the Herdr terminal of a Claude session, found by its
# Claude name, as "<address><TAB><status>", one line per match.
#
#   find-session.sh "<name>"
#
# The name is the session's --name, read from the command its terminal runs.
# A session started without --name is matched by its terminal title. The
# Herdr space and tab are not used: a session started from another session's
# terminal lands in that session's space, so its space says nothing about it.
#
# No line means no live session has the name. Two lines mean two sessions
# share it, which is a naming fault to report.
set -euo pipefail

if [ $# -ne 1 ] || [ -z "$1" ]; then
  echo "usage: find-session.sh <name>" >&2
  exit 2
fi

# The value after --name, from argv or from an "sh -c" command line; else null.
read -r -d '' program <<'JQ' || true
def claude_name:
  (.foreground.argv // []) as $a
  | ($a | index("--name")) as $i
  | if $i != null then $a[$i + 1]
    else
      ($a | join(" ")) as $line
      | first(
          ($line | capture("--name '(?<n>[^']*)'") | .n),
          ($line | capture("--name \"(?<n>[^\"]*)\"") | .n),
          ($line | capture("--name (?<n>[^ '\"]+)") | .n),
          null
        )
    end;
select((claude_name // .title) == $n)
| [.address, (.status.state // "")] | @tsv
JQ

hc ls --json | jq -r '.terminals[] | select(.agent == "claude-code") | .address' |
  while IFS= read -r address; do
    hc get "$address" --json 2>/dev/null || true
  done |
  jq -r --arg n "$1" "$program"
