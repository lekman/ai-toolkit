#!/usr/bin/env bash
# Replaces Commander with a fresh session that starts from files, not from its conversation.
# Usage: fresh.sh [--dry-run]
# Order: check that the charter and a handover written in the last 30 minutes exist and that no
# ledger row would be lost (fresh.ts check), build the boot prompt from the roster (fresh.ts
# prompt), plan a fresh start of the one Commander session (plan.sh --fresh-prompt), show the
# dry run, and without --dry-run start the run detached. The run exits the old session, starts
# the new one in the same terminal with no --resume, and resumes the old conversation when the
# new session is not up after 90 s and the terminal is back at a shell.
# The handover is written by the session before this script runs; see the skill.
set -euo pipefail

dry=0
case "${1:-}" in
  "") ;;
  --dry-run) dry=1 ;;
  *) echo "usage: fresh.sh [--dry-run]" >&2; exit 2 ;;
esac
here=$(cd "$(dirname "$0")" && pwd)
tool="$here/../../../scripts/fresh.ts"
command -v bun >/dev/null || { echo "bun is required" >&2; exit 1; }

bun "$tool" check
# A folder of its own for each run, so two runs cannot read each other's prompt or plan.
run_dir=$(mktemp -d "${TMPDIR:-/tmp}/commander-fresh.XXXXXX")
prompt="$run_dir/boot-prompt.txt"
plan="$run_dir/restart-plan.json"
bun "$tool" prompt >"$prompt"
"$here/plan.sh" --fresh-prompt "$prompt" --out "$plan"
"$here/restart.sh" --dry-run --plan "$plan"
[ "$dry" = 1 ] && exit 0
"$here/run-detached.sh" --plan "$plan"
