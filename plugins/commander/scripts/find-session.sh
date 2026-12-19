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
# share it, which is a naming fault to report. Exit code 3 means a terminal
# could not be read; treat it as unknown and use the relay.
set -euo pipefail

if [ $# -ne 1 ] || [ -z "$1" ]; then
  echo "usage: find-session.sh <name>" >&2
  exit 2
fi

# The value after --name. In a plain argv, only an exact "--name" token
# counts. When the terminal runs a shell with -c, the command string after
# -c is searched instead. Anything else gives null. In that string the
# command is "claude" or a launcher named "claude-<word>", such as one that
# sets CLAUDE_CONFIG_DIR for a second account and then runs claude.
read -r -d '' program <<'JQ' || true
def shell_name:
  (capture("(^|[ ;&])(\\S*/)?claude(-[A-Za-z0-9_-]+)? [^;&|]*--name '(?<n>[^']*)'") | .n)
  // (capture("(^|[ ;&])(\\S*/)?claude(-[A-Za-z0-9_-]+)? [^;&|]*--name \"(?<n>[^\"]*)\"") | .n)
  // (capture("(^|[ ;&])(\\S*/)?claude(-[A-Za-z0-9_-]+)? [^;&|]*--name (?<n>[^ '\";&|]+)") | .n);
def claude_name:
  (.foreground.argv // []) as $a
  | ($a | index("--name")) as $i
  | ($a | map(test("^-[a-z]*c$")) | index(true)) as $c
  | if $i != null then $a[$i + 1]
    elif ($a[0] // "" | test("(^|/)(sh|bash|zsh)$")) and $c != null
    then first(($a[$c + 1] // "") | shell_name) // null
    else null end;
select((claude_name // .title) == $n)
| [.address, (.status.state // "")] | @tsv
JQ

# Read every terminal first. A lookup that missed one terminal could report a
# single match where there are two, so it fails instead of printing a part.
addresses=$(hc ls --json | jq -r '.terminals[] | select(.agent == "claude-code") | .address')
details=""
while IFS= read -r address; do
  [ -n "$address" ] || continue
  if ! one=$(hc get "$address" --json 2>/dev/null); then
    echo "find-session: could not read terminal $address, so the lookup is incomplete" >&2
    exit 3
  fi
  details+="$one"$'\n'
done <<<"$addresses"

printf '%s' "$details" | jq -r --arg n "$1" "$program"
