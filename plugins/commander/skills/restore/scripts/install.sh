#!/usr/bin/env bash
# Installs the two launchd jobs of the restore skill on this Mac and loads them.
# Usage: install.sh [--interval S] [--key-wait S] [--pin] [--dry-run]
#   --interval S  how often the snapshot runs, in seconds (default 300)
#   --key-wait S  how long the restore waits for the SSH agent's keys (default 1800)
#   --pin         always run the scripts from this folder, not the newest plugin version
#   --dry-run     print the files it would write, and write nothing
#
# Jobs, in ~/Library/LaunchAgents, labelled with COMMANDER_LAUNCHD_PREFIX (default com.lekman):
#   <prefix>.commander-snapshot  snapshot.sh at login and every --interval seconds
#   <prefix>.commander-restore   restore.sh once at login
# Logs go to ~/Library/Logs/commander-snapshot.log and commander-restore.log.
#
# Loading a job with RunAtLoad runs it at once. So that a first install does
# not restore anything, the installer records the restore for this boot as
# done, and the first restore runs at the next login. When a restore for this
# boot is still pending, it leaves the record alone, and the restore job
# restores the last list when it loads.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=../../restart/scripts/lib.sh
. "$here/../../restart/scripts/lib.sh"

interval=300; key_wait=1800; pin=0; dry=0
while [ $# -gt 0 ]; do
  case "$1" in
    --interval) interval="$2"; shift 2 ;;
    --key-wait) key_wait="$2"; shift 2 ;;
    --pin) pin=1; shift ;;
    --dry-run) dry=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
case "$interval$key_wait" in *[!0-9]*) echo "--interval and --key-wait take whole seconds" >&2; exit 2 ;; esac

prefix="${COMMANDER_LAUNCHD_PREFIX:-com.lekman}"
agents="${LAUNCH_AGENTS_DIR:-$HOME/Library/LaunchAgents}"
logs="${COMMANDER_LOG_DIR:-$HOME/Library/Logs}"
launcher="$COMMANDER_HOME/bin/restore-run.sh"

# launchd starts jobs with PATH=/usr/bin:/bin:/usr/sbin:/sbin, where hc, jq and claude are not.
path_dirs=""
for c in hc jq claude herdr-app; do
  p=$(command -v "$c" 2>/dev/null) || { [ "$c" = herdr-app ] && continue; echo "$c is required on PATH" >&2; exit 1; }
  d=$(dirname "$p")
  case ":$path_dirs:/usr/bin:/bin:/usr/sbin:/sbin:" in *":$d:"*) ;; *) path_dirs="${path_dirs:+$path_dirs:}$d" ;; esac
done
path_dirs="$path_dirs:/usr/bin:/bin:/usr/sbin:/sbin"

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<<"$1"; }

plist() { # label, log name, extra keys, script, arguments...
  local label="$1" logname="$2" extra="$3"; shift 3
  local a args=""
  for a in /bin/bash "$launcher" "$@"; do args="$args    <string>$(xml "$a")</string>
"; done
  cat <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$(xml "$label")</string>
  <key>ProgramArguments</key>
  <array>
$args  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>$(xml "$path_dirs")</string>
    <key>COMMANDER_HOME</key>
    <string>$(xml "$COMMANDER_HOME")</string>
    <key>COMMANDER_RESTORE_SCRIPTS</key>
    <string>$(xml "$here")</string>
    <key>COMMANDER_RESTORE_PIN</key>
    <string>$pin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
$extra  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>$(xml "$logs/$logname.log")</string>
  <key>StandardErrorPath</key>
  <string>$(xml "$logs/$logname.log")</string>
</dict>
</plist>
EOF
}

snapshot_label="$prefix.commander-snapshot"
restore_label="$prefix.commander-restore"
snapshot_plist=$(plist "$snapshot_label" commander-snapshot "  <key>StartInterval</key>
  <integer>$interval</integer>
" snapshot.sh)
restore_plist=$(plist "$restore_label" commander-restore "" restore.sh --key-wait "$key_wait")

if [ "$dry" = 1 ]; then
  echo "Would copy $here/launcher.sh to $launcher"
  echo "Would write $agents/$snapshot_label.plist:"; echo "$snapshot_plist"
  echo "Would write $agents/$restore_label.plist:"; echo "$restore_plist"
  exit 0
fi

mkdir -p "$agents" "$logs" "$(dirname "$launcher")"
cp "$here/launcher.sh" "$launcher"; chmod +x "$launcher"
echo "$snapshot_plist" >"$agents/$snapshot_label.plist"
echo "$restore_plist" >"$agents/$restore_label.plist"
if command -v plutil >/dev/null; then plutil -lint "$agents/$snapshot_label.plist" "$agents/$restore_label.plist" >/dev/null; fi

# Loading the restore job runs it at once. On a first install there is nothing
# to restore, so the restore for this boot is recorded as done and loading it
# restores nothing. When a restore for this boot is still pending, the record is
# left alone and the job restores when it loads. Pending means either:
#   - a restore ran in this boot and did not reach Herdr, or
#   - the list is from an earlier boot and no restore has run in this one.
result="$COMMANDER_HOME/last-restore.json"
list="$COMMANDER_HOME/last-sessions.json"
boot=$(boot_time)
record_boot=$(jq -r '.bootTime // empty' "$result" 2>/dev/null || true)
record_herdr=$(jq -r '.herdr // false' "$result" 2>/dev/null || echo false)
list_boot=$(jq -r 'if (.sessions // []) | length > 0 then .bootTime // empty else empty end' "$list" 2>/dev/null || true)
pending=0
if [ "$record_boot" = "$boot" ]; then
  [ "$record_herdr" = true ] || pending=1
elif [ -n "$list_boot" ] && [ "$list_boot" != "$boot" ]; then
  pending=1
fi
if [ "$pending" = 1 ]; then
  echo "The sessions in $list have not been restored in this boot, so the restore job restores them when it loads."
elif [ "$record_boot" != "$boot" ]; then
  mkdir -p "$COMMANDER_HOME"
  jq -n --argjson boot "$boot" --argjson now "$(date +%s)" \
    '{bootTime: $boot, startedAt: $now, finishedAt: $now, herdr: true, complete: true, dryRun: false,
      listFile: null, listRecordedAt: null, sessions: [], machines: [],
      note: "Installed. The first restore runs at the next login."}' >"$result"
fi

if [ -n "${COMMANDER_NO_LAUNCHCTL:-}" ]; then echo "Wrote the jobs; COMMANDER_NO_LAUNCHCTL is set, so they are not loaded."; exit 0; fi
domain="gui/$(id -u)"
for label in "$snapshot_label" "$restore_label"; do
  launchctl bootout "$domain/$label" 2>/dev/null || true
  launchctl bootstrap "$domain" "$agents/$label.plist"
  echo "Loaded $label"
done
echo "Snapshot every ${interval}s to $COMMANDER_HOME/last-sessions.json. Logs in $logs/commander-*.log."
