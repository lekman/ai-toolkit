# The list of sessions to bring back after a reboot, built from the sessions
# collect_sessions (restart/scripts/lib.sh) prints. Run with -s, with -L set to
# the restart scripts folder, and with:
#   $now   the time of the snapshot, in epoch seconds
#   $boot  when this machine last started, in epoch seconds
#
# A session is listed when it is a CLI session in a Herdr terminal on this
# machine, running claude. Claude Desktop, editor sessions and terminals on
# other machines are left out: the restore can only start a session again in
# a terminal here.
include "launch";

def split_where:
  (. // "") | split(" / ") as $p
  | if ($p | length) >= 2 then {spaceName: ($p[:-1] | join(" / ")), tabName: $p[-1]}
    else {spaceName: null, tabName: null} end;

{
  version: 1,
  recordedAt: $now,
  bootTime: $boot,
  sessions: [
    .[]
    | select(.terminal != null and (.terminal | contains("/") | not))
    | select(.entrypoint == "cli" and .argv != null and (.argv[0] // "" | test("(^|/)claude$")))
    | . as $s
    | {
        sessionId,
        label,
        named,
        rc,
        commander,
        terminal,
        space,
        tab,
        where,
        cwd,
        account,
        configDir,
        configEnv,
        argv,
        launch: launch($s),
        transcript,
        transcriptAt,
        pid
      } + (.where | split_where)
  ]
  | unique_by(.sessionId) | sort_by(.where // "", .terminal)
}
