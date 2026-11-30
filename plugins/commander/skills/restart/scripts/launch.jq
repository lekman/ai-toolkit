# The argv that starts a session again, shared by plan.sh and the restore
# skill. Include it with `jq -L <this folder> 'include "launch"; ...'`.
#
# launch($s) takes a session from collect_sessions (lib.sh) and returns its
# old argv without --resume/--continue, plus --name and --remote-control when
# the session had them by /rename or /remote-control.
def launch($s):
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
