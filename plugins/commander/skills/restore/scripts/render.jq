# Writes a restore result (restore.sh, last-restore.json) as Markdown, or as
# the one-line notification with --arg mode summary.
#
# Result fields: bootTime, startedAt, finishedAt, complete, dryRun, listFile,
# listRecordedAt, note, sessions [{label, sessionId, outcome, terminal, detail}],
# machines [{name, outcome, detail}].
# Session outcomes: restarted, started fresh, already running, skipped, failed,
# would resume, would start fresh. Machine outcomes: reconnected,
# already connected, not reconnected, failed, would reconnect.

def stamp: if . == null then "-" else strflocaltime("%d %b %H:%M") end;
def cell: tostring | gsub("\\|"; "\\|") | gsub("\n"; " ");
def count($o): [.sessions[] | select(.outcome == $o)] | length;
def names($o): [.[] | select(.outcome == $o) | .name] | join(", ");

if ($ARGS.named.mode // "markdown") == "summary" then
  ([ (if count("restarted") + count("started fresh") > 0 then "\(count("restarted") + count("started fresh")) restarted" else empty end),
     (if count("already running") > 0 then "\(count("already running")) already running" else empty end),
     (if count("skipped") > 0 then "\(count("skipped")) skipped" else empty end),
     (if count("failed") > 0 then "\(count("failed")) failed" else empty end) ] | join(", ")) as $s
  | (.machines | names("reconnected")) as $up
  | (.machines | [.[] | select(.outcome | IN("not reconnected", "failed")) | .name] | join(", ")) as $down
  | [ (if $s == "" then "No sessions in the list" else "Sessions: \($s)" end),
      (if $up != "" then "Reconnected \($up)" else empty end),
      (if $down != "" then "Not reconnected: \($down)" else empty end),
      (.note // empty) ] | join(". ") + "."
else
  [ (if .dryRun then "# Restore Dry Run" else "# Last Restore" end),
    "",
    "Boot: \(.bootTime | stamp). Ran: \(.startedAt | stamp) to \(.finishedAt | stamp)."
      + " List: \(.listFile // "-"), recorded \(.listRecordedAt | stamp).",
    (if .note then "", .note else empty end),
    "",
    "## Sessions",
    "",
    (if (.sessions | length) == 0 then "No sessions in the list."
     else "| Session | Outcome | Terminal | Detail |",
          "| ------- | ------- | -------- | ------ |",
          (.sessions[] | "| \(.label // .sessionId | cell) | \(.outcome) | \(.terminal // "-" | cell) | \(.detail // "" | cell) |")
     end),
    "",
    "## Machines",
    "",
    (if (.machines | length) == 0 then "No machine needed a login."
     else "| Machine | Outcome | Detail |",
          "| ------- | ------- | ------ |",
          (.machines[] | "| \(.name | cell) | \(.outcome) | \(.detail // "" | cell) |")
     end)
  ] | join("\n")
end
