#!/usr/bin/env bash
# Only the session that moves the handover may add it to its context.
file=.tmp/session-handover.md
[ -f "$file" ] || exit 0
base=".tmp/session-handover-$(date +%Y%m%d-%H%M%S)"
archive="$base.md"
n=0
# Reserve a destination without replacing a previous handover.
until (set -C; : >"$archive") 2>/dev/null; do
  [ -e "$archive" ] || exit 1
  n=$((n + 1))
  archive="$base-$n.md"
done
if ! mv -f "$file" "$archive" 2>/dev/null; then
  rm -f "$archive"
  exit 0
fi

echo 'A handover from the previous session exists. Read it now and follow its "Next session" instructions before anything else:'
cat "$archive" || exit 1
echo "(Handover consumed and archived to $archive — move it back to $file to replay it.)"
