# Decides whether a new snapshot may replace the last list. Run with -n and:
#   $old       the last list, or null when there is none
#   $new       the new list (record.jq)
#   $restored  the boot time of the last restore that reached Herdr, or null
#   $force     true to write whatever the rest says
#
# Prints {write, reason, keepPrevious, changed}.
#
# Just after a boot, most sessions are gone, so a snapshot then would replace
# the list the restore needs with a short one. While the last list is from an
# earlier boot and the restore for this boot has not run, a new list replaces
# it only when it still holds every session of the last one.
# keepPrevious is true when a write drops a session: the caller keeps the old
# list beside the new one, so a session closed by mistake can still be found.

def ids($d): [($d.sessions // [])[] | .sessionId];

(ids($old) - ids($new)) as $dropped
| (if $force then {write: true, reason: "forced"}
   elif $old == null then {write: true, reason: "first list"}
   elif ($old.bootTime // null) == $new.bootTime then {write: true, reason: "same boot"}
   elif $restored != null and $restored == $new.bootTime then {write: true, reason: "the restore for this boot has run"}
   elif ($dropped | length) == 0 then {write: true, reason: "holds every session of the last list"}
   else {write: false,
         reason: "the last list is from before this boot and the restore has not run; \($dropped | length) of its sessions are not open"}
   end)
| . + {
    keepPrevious: (.write and $old != null and ($dropped | length) > 0),
    changed: ($old == null or (ids($old) | sort) != (ids($new) | sort))
  }
