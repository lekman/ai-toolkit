#!/usr/bin/env bash
# Builds the restart plan and writes it as JSON.
# Usage: plan.sh [--keep all|config|Name,Name] [--idle-only] [--allow-stale] [--out FILE]
#   --keep all        restart every session that runs in a Herdr terminal; leave the rest alone (default)
#   --keep config     the names in ~/.claude/commander/restart.json (see keep.sh)
#   --keep A,B        restart only the sessions A and B; stop every other CLI session that
#                     runs in a Herdr terminal. Claude Desktop, editor and other sessions
#                     outside Herdr are never stopped: they are "leave".
#   --idle-only       leave out sessions that are working: they are marked "skip", not
#                     restarted and not stopped
#   --allow-stale     restart a session whose transcript was last written more than 24 hours
#                     ago. Without it such a session is "skip": resuming a transcript the
#                     session stopped writing rolls it back to that old conversation.
# A Commander session (--agent commander:commander) is never stopped. When kept, it restarts
# after every other session, and before the session that runs the restart.
# A name matches the session's --name or its session name (case-insensitive).
# Per session the plan holds: action restart|stop|leave|skip, the Herdr terminal, its state,
# the launch argv, the working folder, and whether a transcript exists (resume needs one).
# Without Herdr every session is "leave": there is no terminal to start it again in.
set -euo pipefail

keep="all"; idle_only=false; allow_stale=false; out="${TMPDIR:-/tmp}/restart-plan.json"
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) keep="$2"; shift 2 ;;
    --idle-only) idle_only=true; shift ;;
    --allow-stale) allow_stale=true; shift ;;
    --out) out="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
for c in jq claude; do command -v "$c" >/dev/null || { echo "$c is required" >&2; exit 1; }; done
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

if [ "$keep" = config ]; then
  [ -f "$KEEP_FILE" ] || { echo "No keep list at $KEEP_FILE. Make one with keep.sh suggest and keep.sh write." >&2; exit 3; }
  keep=$(jq -r '.keep | join(",")' "$KEEP_FILE")
  [ -n "$keep" ] || { echo "The keep list in $KEEP_FILE is empty." >&2; exit 3; }
fi

herdr=true
herdr_available || { herdr=false; echo "Herdr is not available on this machine, so every session is left as it is."; }

mkdir -p "$(dirname "$out")"
entries=$(collect_sessions)
[ -n "$entries" ] || entries=""

jq -s --arg keep "$keep" --argjson herdr "$herdr" --argjson idle "$idle_only" --argjson stale "$allow_stale" '
  ($keep | ascii_downcase | split(",") | map(gsub("^\\s+|\\s+$"; ""))) as $want
  # The relaunch argv: the old argv without --resume/--continue, plus --name and
  # --remote-control when the session had them by /rename or /remote-control.
  | def launch($s):
      ($s.argv // []) as $a
      | [range(0; $a | length)]
      | map(select(
          ($a[.] | IN("--resume", "-r", "--continue", "-c") | not)
          and ($a[.] | startswith("--resume=") | not)
          # A bare --resume takes no id when a flag follows it, so keep the flag.
          and (. == 0 or ($a[. - 1] | IN("--resume", "-r") | not) or ($a[.] | startswith("-")))))
      | map($a[.])
      | . + (if $s.named and ($a | index("--name")) == null and $s.label != null then ["--name", $s.label] else [] end)
      | . + (if $s.rc and ($a | index("--remote-control")) == null
             then ["--remote-control"] + (if $s.named and $s.label != null then [$s.label] else [] end)
             else [] end);
  map(. as $s
      | ($keep == "all" or ((($s.label // "") | ascii_downcase) as $l | (($s.name // "") | ascii_downcase) as $n
          | ($want | index($l) != null or index($n) != null))) as $kept
      | ($s.terminal != null and $s.argv != null and ($s.argv[0] | test("claude$"))) as $relaunchable
      | (if ($herdr | not) then "leave"
         elif $kept and $relaunchable then "restart"
         elif $kept then "leave"
         elif $s.commander then "leave"
         elif $s.terminal != null and $s.entrypoint == "cli" then "stop"
         else "leave" end) as $action
      | (($s.transcriptAge // 0) > 86400) as $old
      | (if $idle and $s.working and ($action | IN("restart", "stop")) then ["skip", "working"]
         elif $action == "restart" and $old and ($stale | not)
           then ["skip", "transcript last written \($s.transcriptAt | strflocaltime("%d %b %H:%M")), over 24 h ago; --allow-stale restarts it"]
         elif $action == "leave" and $s.commander and ($kept | not) then ["leave", "Commander is never stopped"]
         else [$action, null] end) as [$act, $why]
      | $s + { action: $act, reason: $why,
               launch: (if $relaunchable then launch($s) else null end) })
  | { keep: $keep, idleOnly: $idle, allowStale: $stale, herdr: $herdr, created: (now | floor), sessions: . }' <<<"$entries" >"$out"

echo "$out"
jq -r 'def age: if . == null then "-" elif . < 3600 then "\(. / 60 | floor) min" else "\(. / 3600 | floor) h" end;
  .sessions[] | [.action, .pid, (.label // "-"), .entrypoint, (.terminal // "-"), (.state // "-"), .status,
  .account, (if .transcript then "resume" else "fresh start" end), (.transcriptAge | age), .cwd, (.reason // "")] | @tsv' "$out" \
  | (printf 'ACTION\tPID\tSESSION\tSOURCE\tTERMINAL\tSTATE\tSTATUS\tACCOUNT\tLAUNCH\tWRITTEN\tCWD\tWHY\n'; cat) | column -t -s $'\t'
