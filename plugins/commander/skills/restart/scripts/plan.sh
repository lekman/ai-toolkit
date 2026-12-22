#!/usr/bin/env bash
# Builds the restart plan and writes it as JSON.
# Usage: plan.sh [--keep all|config|Name,Name] [--only Name,Name] [--model MODEL]
#                [--idle-only] [--allow-stale] [--background-work skip|stop]
#                [--fresh-prompt FILE] [--out FILE]
#   --keep all        restart every session that runs in a Herdr terminal; leave the rest alone (default)
#   --keep config     the names in ~/.claude/commander/restart.json (see keep.sh)
#   --keep A,B        restart only the sessions A and B; stop every other CLI session that
#                     runs in a Herdr terminal. Claude Desktop, editor and other sessions
#                     outside Herdr are never stopped: they are "leave".
#   --only A,B        restart only the sessions A and B and leave every other session as it
#                     is. Unlike --keep A,B, it stops nothing.
#   --model MODEL     restart each session with --model MODEL, in place of the model it had
#   --idle-only       leave out sessions that are working: they are marked "skip", not
#                     restarted and not stopped
#   --allow-stale     restart a session whose transcript was last written more than 24 hours
#                     ago. Without it such a session is "skip": resuming a transcript the
#                     session stopped writing rolls it back to that old conversation.
#   --background-work what a real run does when /exit asks "Background work is running"
#                     (a scheduled task or a background command). skip (default): press Esc,
#                     leave the session running and report it. stop: choose "Exit and stop
#                     tasks", which ends that work, and restart the session.
#   --fresh-prompt FILE  plan a fresh start of Commander and nothing else: the one session
#                     that runs --agent commander:commander, or carries the roster's commander
#                     name, restarts with no --resume and with FILE's text as its first prompt.
#                     Every other session is "leave". Background work is stopped, because the
#                     new Commander starts its own. Exits 4 unless exactly one such session
#                     runs in a Herdr terminal.
# A Commander session (--agent commander:commander) is never stopped. When kept, it restarts
# after every other session, and before the session that runs the restart.
# A name matches the session's --name or its session name (case-insensitive).
# Per session the plan holds: action restart|stop|leave|skip, the Herdr terminal, its state,
# the launch argv, the working folder, and whether a transcript exists (resume needs one).
# Without Herdr every session is "leave": there is no terminal to start it again in.
set -euo pipefail

keep="all"; only=""; only_given=false; model=""; idle_only=false; allow_stale=false; background=skip; fresh=""; out="${TMPDIR:-/tmp}/restart-plan.json"
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) keep="$2"; shift 2 ;;
    --only) only="$2"; only_given=true; shift 2 ;;
    --model) model="$2"; shift 2 ;;
    --idle-only) idle_only=true; shift ;;
    --allow-stale) allow_stale=true; shift ;;
    --background-work) background="$2"; shift 2 ;;
    --fresh-prompt) fresh="$2"; shift 2 ;;
    --out) out="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
if [ "$only_given" = true ]; then
  [ -n "$(tr -d ',[:space:]' <<<"$only")" ] || { echo "--only needs at least one session name" >&2; exit 2; }
  [ -z "$fresh" ] || { echo "--only and --fresh-prompt cannot be used together" >&2; exit 2; }
fi
case "$background" in skip|stop) ;; *) echo "--background-work takes skip or stop" >&2; exit 2 ;; esac
for c in jq claude; do command -v "$c" >/dev/null || { echo "$c is required" >&2; exit 1; }; done
# shellcheck source=lib.sh
. "$(dirname "$0")/lib.sh"

if [ "$keep" = config ]; then
  [ -f "$KEEP_FILE" ] || { echo "No keep list at $KEEP_FILE. Make one with keep.sh suggest and keep.sh write." >&2; exit 3; }
  keep=$(jq -r '.keep | join(",")' "$KEEP_FILE")
  [ -n "$keep" ] || { echo "The keep list in $KEEP_FILE is empty." >&2; exit 3; }
fi

prompt=""; commander_name=""
if [ -n "$fresh" ]; then
  [ -s "$fresh" ] || { echo "no boot prompt at $fresh" >&2; exit 2; }
  prompt=$(cat "$fresh"); background=stop
  commander_name=$(jq -r '.commander // "Commander"' "${COMMANDER_ROSTER:-$HOME/.claude/commander.json}" 2>/dev/null || echo Commander)
fi

herdr=true
herdr_available || { herdr=false; echo "Herdr is not available on this machine, so every session is left as it is."; }

mkdir -p "$(dirname "$out")"
entries=$(collect_sessions)
[ -n "$entries" ] || entries=""

jq -s -L "$(dirname "$0")" --arg keep "$keep" --arg only "$only" --arg model "$model" --argjson herdr "$herdr" --argjson idle "$idle_only" --argjson stale "$allow_stale" --arg background "$background" --arg prompt "$prompt" --arg commander "$commander_name" '
  # launch($s): the relaunch argv, from launch.jq.
  include "launch";
  def names: ascii_downcase | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != ""));
  def named($list): ((.label // "") | ascii_downcase) as $l | ((.name // "") | ascii_downcase) as $n
    | ($list | index($l) != null or index($n) != null);
  # The argv with any --model and its value replaced by --model $model.
  def with_model: if $model == "" then . else
      . as $a
      | [range(0; $a | length) as $i
         | select(($a[$i] != "--model") and (($i > 0 and $a[$i - 1] == "--model") | not)
                  and ($a[$i] | startswith("--model=") | not))
         | $a[$i]] + ["--model", $model] end;
  ($keep | names) as $want
  | ($only | names) as $onlyList
  | ($prompt != "") as $fresh
  | map(. as $s
      | ($fresh and ($s.commander or ((($s.label // "") | ascii_downcase) == ($commander | ascii_downcase)))) as $target
      | ($keep == "all" or ((($s.label // "") | ascii_downcase) as $l | (($s.name // "") | ascii_downcase) as $n
          | ($want | index($l) != null or index($n) != null))) as $kept
      | ($s.terminal != null and $s.argv != null and ($s.argv[0] | test("claude$"))) as $relaunchable
      | (if ($herdr | not) then "leave"
         elif ($onlyList | length) > 0 then (if ($s | named($onlyList)) and $relaunchable then "restart" else "leave" end)
         elif $fresh then (if $target and $relaunchable then "restart" else "leave" end)
         elif $kept and $relaunchable then "restart"
         elif $kept then "leave"
         elif $s.commander then "leave"
         elif $s.terminal != null and $s.entrypoint == "cli" then "stop"
         else "leave" end) as $action
      | (($s.transcriptAge // 0) > 86400) as $old
      # The session running this skill looks busy now. When it is kept, it restarts
      # last, after its turn ends, so it is not skipped. When it would be stopped,
      # it is skipped like any working session.
      | (if $idle and $s.working and ($action | IN("restart", "stop"))
            and (($s.self and $action == "restart") | not) then ["skip", "working"]
         elif $fresh then [$action, (if $target then null else "a fresh start restarts only Commander" end)]
         elif $action == "restart" and $old and ($stale | not)
           then ["skip", "transcript last written \($s.transcriptAt | strflocaltime("%d %b %H:%M")), over 24 h ago; --allow-stale restarts it"]
         elif ($onlyList | length) > 0 and $action == "leave" and (($s | named($onlyList)) | not) then ["leave", "not named in --only"]
         elif $action == "leave" and $s.commander and ($kept | not) then ["leave", "Commander is never stopped"]
         else [$action, null] end) as [$act, $why]
      | $s + { action: $act, reason: $why,
               fresh: ($target and $act == "restart"),
               prompt: (if $target and $act == "restart" then $prompt else null end),
               launch: (if $relaunchable then launch($s)
                          | if $target and (index("--agent") == null) and (any(.[]; startswith("--agent=")) | not)
                            then . + ["--agent", "commander:commander"] else . end
                          | with_model
                        else null end) })
  | { keep: $keep, only: (if $only == "" then null else $only end), model: (if $model == "" then null else $model end), idleOnly: $idle, allowStale: $stale, backgroundWork: $background, herdr: $herdr, created: (now | floor), sessions: . }' <<<"$entries" >"$out"

if [ "$only_given" = true ]; then
  jq -r --arg only "$only" '($only | ascii_downcase | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != ""))) as $want
    | [.sessions[] | (.label // "" | ascii_downcase), (.name // "" | ascii_downcase)] as $have
    | $want[] | . as $w | select(($have | index($w)) == null)' "$out" \
    | while IFS= read -r n; do echo "--only: no session is named $n" >&2; done
fi
if [ -n "$fresh" ]; then
  n=$(jq '[.sessions[] | select(.fresh)] | length' "$out")
  [ "$n" = 1 ] || { echo "A fresh start needs exactly one Commander session in a Herdr terminal; found $n." >&2; exit 4; }
fi
echo "$out"
jq -r 'def age: if . == null then "-" elif . < 3600 then "\(. / 60 | floor) min" else "\(. / 3600 | floor) h" end;
  .sessions[] | [.action, .pid, (.label // "-"), .entrypoint, (.terminal // "-"), (.state // "-"), .status,
  .account, (if .transcript then "resume" else "fresh start" end), (.transcriptAge | age), .cwd, (.reason // "")] | @tsv' "$out" \
  | (printf 'ACTION\tPID\tSESSION\tSOURCE\tTERMINAL\tSTATE\tSTATUS\tACCOUNT\tLAUNCH\tWRITTEN\tCWD\tWHY\n'; cat) | column -t -s $'\t'
