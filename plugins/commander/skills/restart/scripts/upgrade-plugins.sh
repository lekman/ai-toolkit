#!/usr/bin/env bash
# Updates every marketplace, then every installed plugin in the scope it was installed in.
# Usage: upgrade-plugins.sh [--dry-run]
# A project or local scope plugin is updated from its projectPath; a path that no longer
# exists is skipped. @builtin plugins are skipped. A plugin installed in the same scope and
# folder twice is updated once.
# It never passes -y. When a marketplace changes a plugin's install command, `claude plugin
# update` refuses without a person: the script prints the command and its sha256, and the
# line a person runs after reading it (--accept-command <sha256>). Stdin is closed, so no
# update can wait on a prompt.
# Exit 0 when every update is "ok", 1 when one failed or needs a person.
set -uo pipefail

dry=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
for c in jq claude; do command -v "$c" >/dev/null || { echo "$c is required" >&2; exit 1; }; done

log() { printf '%s  %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail=0

if [ "$dry" = 1 ]; then
  log "would update every marketplace (claude plugin marketplace update)"
elif out=$(claude plugin marketplace update </dev/null 2>&1); then
  log "marketplaces updated"
else
  # Claude names the marketplaces it could not refresh, such as a private one this machine
  # cannot reach. Their plugins update from the catalog already on this machine.
  log "PROBLEM: not every marketplace updated: $(tr '\r' '\n' <<<"$out" | grep -v '^[[:space:]]*$' | tail -2 | tr '\n' ' ')"
  fail=1
fi

list=$(claude plugin list --json </dev/null 2>/dev/null) || { log "PROBLEM: claude plugin list --json failed"; exit 1; }
# One line per id, scope and folder: id, scope, folder ("~" for user scope), version.
rows=$(jq -r '(if type == "array" then . else .plugins end)
  | map(select((.scope | IN("user", "project", "local")) and (.id | endswith("@builtin") | not)))
  | map({id, scope, where: (.projectPath // "~"), version: (.version // "-")})
  | unique_by([.id, .scope, .where]) | .[] | [.id, .scope, .where, .version] | @tsv' <<<"$list")

updated=0; current=0; skipped=0
while IFS=$'\t' read -r id scope where version; do
  [ -n "$id" ] || continue
  dir=${where/#\~/$HOME}
  if [ ! -d "$dir" ]; then
    log "skipped: $id ($scope, $where): the folder no longer exists"; skipped=$((skipped + 1)); continue
  fi
  if [ "$dry" = 1 ]; then
    log "would update: $id ($scope, $where), now $version"; continue
  fi
  out=$(cd "$dir" && claude plugin update "$id" --scope "$scope" --json </dev/null 2>/dev/null | tail -1)
  outcome=$(jq -r '.outcome // empty' <<<"$out" 2>/dev/null)
  if [ "$outcome" = ok ]; then
    case "$(jq -r '.updateOutcome // empty' <<<"$out")" in
      up_to_date) current=$((current + 1)) ;;
      *) updated=$((updated + 1)); log "updated: $id ($scope, $where) $(jq -r '"\(.oldVersion // "?") -> \(.newVersion // "?")"' <<<"$out")" ;;
    esac
  elif sha=$(jq -er '.shownCommand.sha256' <<<"$out" 2>/dev/null); then
    fail=1
    log "NEEDS A PERSON: $id ($scope, $where): its marketplace changed the install command to:"
    log "    $(jq -c '.shownCommand.command // .shownCommand' <<<"$out")"
    log "    Read it. To accept that exact command, run: cd $(printf '%q' "$dir") && claude plugin update $id --scope $scope --accept-command $sha"
  else
    fail=1
    log "PROBLEM: $id ($scope, $where) did not update: $(jq -r '.message // empty' <<<"$out" 2>/dev/null | head -c 300)"
    [ -n "$outcome" ] || log "    output: ${out:0:300}"
  fi
done <<<"$rows"

[ "$dry" = 1 ] || log "plugins: $updated updated, $current already current, $skipped skipped"
exit "$fail"
