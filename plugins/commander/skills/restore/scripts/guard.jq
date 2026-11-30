# Decides whether a new snapshot may replace the last list. Run with -n and:
#   $old       the last list, or null when there is none
#   $new       the new list (record.jq)
#   $restored  the boot time of the last restore that reached Herdr, or null
#   $force     true to write whatever the rest says
#
# Prints {write, reason, keepPrevious, changed}.
#
# Just after a boot, most sessions are gone, so a snapshot then would replace
# the list the restore needs with a short one. Until a restore has run for
# this boot, a new list replaces the last one only when it still holds every
# session of it. That holds even when a snapshot in this boot has already
# written a list: a session from before the boot can close again before the
# restore reads the list. install.sh records a restore for the boot it runs
# in, so on a machine with the jobs installed the hold lasts from a boot to
# that boot's restore.
#
# A list captured before the last one never replaces it: two snapshots can
# overlap, and the one that finishes last may hold the older capture.
#
# keepPrevious is true when a write drops a session: the caller keeps the old
# list beside the new one, so a session closed by mistake can still be found.

def ids($d): [($d.sessions // [])[] | .sessionId];

(ids($old) - ids($new)) as $dropped
| (if $force then {write: true, reason: "forced"}
   elif $old == null then {write: true, reason: "first list"}
   elif ($new.recordedAt // 0) < ($old.recordedAt // 0) then {write: false, reason: "the last list was captured after this one"}
   elif $restored != null and $restored == $new.bootTime then {write: true, reason: "the restore for this boot has run"}
   elif ($dropped | length) == 0 then {write: true, reason: "holds every session of the last list"}
   else {write: false,
         reason: "the restore for this boot has not run; \($dropped | length) sessions of the last list are not open"}
   end)
| . + {
    keepPrevious: (.write and $old != null and ($dropped | length) > 0),
    changed: ($old == null or (ids($old) | sort) != (ids($new) | sort))
  }
