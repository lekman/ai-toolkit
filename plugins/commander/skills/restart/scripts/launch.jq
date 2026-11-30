# The argv that starts a session again, shared by plan.sh and the restore
# skill. Include it with `jq -L <this folder> 'include "launch"; ...'`.
#
# launch($s) takes a session from collect_sessions (lib.sh) and returns its
# old argv with these left out, plus --name and --remote-control when the
# session had them by /rename or /remote-control:
#   --resume/-r and its id, --continue/-c: the caller adds --resume <id>
#   --fork-session: with --resume it would make a new session, not resume this one
#   --session-id and its id: the id belongs to the session being resumed
#   the prompt: an argument that is no flag's value. With --resume, Claude
#   would send it again as a new turn and repeat work already done.
#
# An argument after a flag counts as that flag's value, unless the flag is in
# switches and takes none. A flag in lists takes every argument up to the next
# flag, as Claude's parser does. So an unknown flag keeps its value, and only
# an argument that follows a known switch, or no flag, is read as the prompt.

def switches:
  ["--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--verbose",
   "--ide", "--chrome", "--no-chrome", "--strict-mcp-config", "--include-partial-messages",
   "--replay-user-messages", "--disable-slash-commands", "--print", "-p"];
def lists:
  ["--add-dir", "--allowedTools", "--allowed-tools", "--disallowedTools", "--disallowed-tools",
   "--mcp-config", "--betas", "--tools", "--plugin-dir"];
def dropped: ["--continue", "-c", "--fork-session"];
def dropped_with_value: ["--resume", "-r", "--session-id"];

def launch($s):
  ($s.argv // []) as $a
  | reduce range(1; $a | length) as $i
      ({out: [$a[0] // "claude"], expect: "none", rest: false};
       $a[$i] as $x
       | if .rest then .
         elif $x == "--" then .rest = true
         elif ($x | startswith("-")) then
           if ($x | IN(dropped[])) then .expect = "none"
           elif ($x | IN(dropped_with_value[])) then .expect = "drop"
           elif ($x | test("^--(resume|session-id)=")) then .expect = "none"
           elif ($x | contains("=")) then .out += [$x] | .expect = "none"
           elif ($x | IN(switches[])) then .out += [$x] | .expect = "none"
           elif ($x | IN(lists[])) then .out += [$x] | .expect = "list"
           else .out += [$x] | .expect = "one" end
         # The id after --resume or --session-id. A flag that follows a bare --resume is kept above.
         elif .expect == "drop" then .expect = "none"
         elif .expect == "one" then .out += [$x] | .expect = "none"
         elif .expect == "list" then .out += [$x]
         # The prompt, and every word after "--".
         else . end)
  | .out
  | . + (if $s.named and (index("--name")) == null and $s.label != null then ["--name", $s.label] else [] end)
  | . + (if $s.rc and (index("--remote-control")) == null
         then ["--remote-control"] + (if $s.named and $s.label != null then [$s.label] else [] end)
         else [] end);
