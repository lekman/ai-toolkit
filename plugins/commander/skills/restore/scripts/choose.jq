# Chooses what the restore does with each session in the last list.
# Input: the list (record.jq). Run with --argjson facts, an object of what is
# true now:
#   now           epoch seconds
#   terminals     [{address, shell, space, tab}]: every live local terminal;
#                 shell is true when its foreground program is a shell
#   spaces        [{id, name}] from the Herdr app, or null when the app does not answer
#   open          the session ids of the sessions running now
#   transcripts   {sessionId: last write in epoch seconds, or null}
#   folders       {folder: true when it exists}
#   selfTerminal  the terminal of the session that runs the restore, or null
#   selfSession   that session's id, or null
#   allowStale    true to resume a transcript older than 24 hours
#
# Prints one decision per session, Commander sessions last:
#   action   resume | start (no transcript, so a fresh start) | running | skip
#   reason   why, for running and skip
#   target   where it starts, for resume and start:
#     {kind: "terminal", address}         its terminal, or another at a shell in the same tab
#     {kind: "tab", space, name}          a new tab in its space
#     {kind: "space", name}               a new space, when its space is gone
#     {kind: "detached", space}           a terminal with no tab, when the Herdr app does not answer
#
# The rules follow /commander:restart. A transcript last written more than 24
# hours ago is skipped, because resuming it rolls the session back to that old
# conversation. The terminal of the session that runs the restore is never
# typed into, and no terminal is given to two sessions.

$facts as $f
| def stamp: strflocaltime("%d %b %H:%M");
  def numbered: test("^[0-9]+$");
  def usable($used): .shell and (.address | IN($used[]) | not) and .address != $f.selfTerminal;
  # A terminal in a space other than the session's is never used.
  def same_space($s): $s.space == null or .space == null or .space == $s.space;
  # The terminal for a session: its own when it sits at a shell in the same
  # space, else another at a shell in the same tab of the same space.
  def pick_terminal($s; $used):
    ([$f.terminals[] | select(usable($used) and same_space($s))]) as $free
    | (first($free[] | select(.address == $s.terminal))
       // first($free[] | select($s.tab != null and .tab == $s.tab))
       // null);
  def target($s; $used):
    pick_terminal($s; $used) as $t
    | if $t != null then {kind: "terminal", address: $t.address}
      elif $f.spaces == null then {kind: "detached", space: $s.space}
      else (first($f.spaces[] | select(.id == $s.space))
            // first($f.spaces[] | select($s.spaceName != null and .name == $s.spaceName))
            // null) as $sp
        | if $sp != null
          then {kind: "tab", space: $sp.id,
                name: (if ($s.tabName // "" | numbered) or $s.tabName == "" then null else $s.tabName end)}
          else {kind: "space", name: ($s.spaceName // ($s.cwd | split("/") | last))}
          end
      end;
  # Each session once, in list order, Commander sessions last (sort_by is stable).
  reduce ((.sessions // []) | to_entries | unique_by(.value.sessionId) | sort_by(.key) | map(.value)
          | sort_by(.commander // false) | .[]) as $s
    ({used: [], out: []};
     ($f.transcripts[$s.sessionId] // null) as $written
     | (if $s.sessionId == $f.selfSession then {action: "running", reason: "this is the session running the restore"}
        elif ($s.sessionId | IN($f.open[])) then {action: "running", reason: "already running"}
        elif ($f.folders[$s.cwd] // false) | not then {action: "skip", reason: "folder \($s.cwd) no longer exists"}
        elif $written != null and ($f.now - $written) > 86400 and (($f.allowStale // false) | not)
          then {action: "skip", reason: "transcript last written \($written | stamp), over 24 h ago"}
        else target($s; .used) as $t
          | {action: (if $written != null then "resume" else "start" end), target: $t,
             reason: (if $written == null then "no transcript, so it starts fresh" else null end)}
        end) as $d
     | .used += (if $d.target.kind == "terminal" then [$d.target.address] else [] end)
     | .out += [$s + {action: $d.action, reason: ($d.reason // null), target: ($d.target // null),
                      transcriptAt: $written}])
  | .out
