#!/usr/bin/env bash
# Starts restart.sh in its own session so it survives the end of the session that starts it.
# Usage: run-detached.sh [restart.sh arguments]
# Output goes to $TMPDIR/restart.log.
set -euo pipefail
log="${TMPDIR:-/tmp}/restart.log"
: >"$log"
RESTART_DETACHED=1 nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' "$(dirname "$0")/restart.sh" "$@" >"$log" 2>&1 </dev/null &
echo "Started restart (pid $!). Log: $log"
