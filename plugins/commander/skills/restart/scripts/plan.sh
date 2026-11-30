#!/usr/bin/env bash
# Builds the restart plan and writes it as JSON.
# Usage: plan.sh [--keep all|Name,Name] [--out FILE]
#   --keep all        restart every session that runs in a Herdr terminal; leave the rest alone (default)
#   --keep A,B        restart only the sessions A and B; stop every other open session
# A name matches the --name given to claude, or the session name (case-insensitive).
# Per session the plan holds: action restart|stop|leave, the Herdr terminal, the launch argv,
# the working folder, and whether a transcript exists (resume needs one).
set -euo pipefail

keep="all"; out="${TMPDIR:-/tmp}/restart-plan.json"
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) keep="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
for c in jq hc claude; do command -v "$c" >/dev/null || { echo "$c is required" >&2; exit 1; }; done

dir="$HOME/.claude/sessions"
self=""; p=$$
while [ "$p" -gt 1 ]; do
  if [ -f "$dir/$p.json" ]; then self=$p; break; fi
  p=$(ps -o ppid= -p "$p" | tr -d ' ')
  [ -n "$p" ] || break
done

# Herdr terminals whose foreground program is a claude session: pid -> terminal JSON.
terms=$(mktemp); trap 'rm -f "$terms"' EXIT
for t in $(hc ls | jq -r '.terminals[].address'); do
  hc get "$t" | jq -c --arg t "$t" '{pid: .foreground.pid, terminal: $t, argv: .foreground.argv, fgcwd: .foreground.cwd, state: .status.state}' >>"$terms"
done

entries=$(mktemp); trap 'rm -f "$terms" "$entries"' EXIT
for f in "$dir"/*.json; do
  [ -e "$f" ] || continue
  pid=$(jq -r '.pid' "$f")
  kill -0 "$pid" 2>/dev/null || continue
  term=$(jq -c --argjson p "$pid" 'select(.pid == $p)' "$terms" | head -1)
  [ -n "$term" ] || term='{}'
  sid=$(jq -r '.sessionId' "$f")
  transcript=false
  ls "$HOME"/.claude/projects/*/"$sid".jsonl >/dev/null 2>&1 && transcript=true
  jq -c --argjson term "$term" --argjson transcript "$transcript" --arg self "$self" '
    {pid, sessionId, name, entrypoint, version, status,
     cwd: ($term.fgcwd // .cwd),
     terminal: ($term.terminal // null),
     argv: ($term.argv // null),
     label: (($term.argv // []) as $a | (($a | index("--name")) as $i | if $i then $a[$i+1] else null end) // .name),
     transcript: $transcript,
     self: (($self != "") and (.pid == ($self | tonumber)))}' "$f" >>"$entries"
done

jq -s --arg keep "$keep" '
  ($keep | ascii_downcase | split(",") | map(gsub("^\\s+|\\s+$"; ""))) as $want
  | map(. as $s
      | ($keep == "all" or ((($s.label // "") | ascii_downcase) as $l | (($s.name // "") | ascii_downcase) as $n | ($want | index($l) != null or index($n) != null))) as $kept
      | $s + { action:
          (if $kept and $s.terminal != null and ($s.argv != null) and ($s.argv[0] | test("claude$")) then "restart"
           elif $kept then "leave"
           else "stop" end) })
  | { keep: $keep, created: (now | floor), sessions: . }' "$entries" >"$out"

echo "$out"
jq -r '.sessions[] | [.action, .pid, .label, (.terminal // "-"), (if .transcript then "resume" else "fresh start" end), .cwd] | @tsv' "$out" \
  | (printf 'ACTION\tPID\tSESSION\tTERMINAL\tLAUNCH\tCWD\n'; cat) | column -t -s $'\t'
