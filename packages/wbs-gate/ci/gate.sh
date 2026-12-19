#!/usr/bin/env bash
# Runs the work breakdown gate for one pull request and writes the result to
# the job summary. The reusable workflow .github/workflows/wbs-gate.yml calls
# it. Every input arrives in the environment:
#
#   WBS_DIR  the folder with tree.yaml and sources.yaml
#   MODE     block (exit 1 on a finding) or report (warn and exit 0)
#   DRIFT    true to compare the issues with the tree
#   EXEMPT   labels, separated by commas, that lift the closes rule
#   REPO     owner/name of the repository that holds the issues
#   PR       the pull request number; empty outside a pull request
#   LABELS   the pull request's labels as a JSON array
#   WBS_CLI  the wbs-gate command (default: this package's cli.ts under bun)
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
read -r -a cli <<<"${WBS_CLI:-bun $here/../src/cli.ts}"
summary="${GITHUB_STEP_SUMMARY:-/dev/stdout}"
mode="${MODE:-block}"
findings=0

case "$mode" in
  block) level=error ;;
  report) level=warning ;;
  *)
    echo "::error::mode must be block or report, not $mode"
    exit 2
    ;;
esac

# Record one rule's result. $1 is the rule, $2 its exit code, $3 its output.
record() {
  local mark="passed"
  if [ "$2" -ne 0 ]; then
    mark="failed"
    findings=$((findings + 1))
    # An annotation is one line, so the full output goes to the summary.
    echo "::$level title=wbs-gate $1::$(printf '%s' "$3" | head -n 1)"
  fi
  printf '%s\n' "$3"
  {
    printf '### %s: %s\n\n```text\n' "$1" "$mark"
    printf '%s\n' "$3" | head -n 200
    printf '```\n\n'
  } >>"$summary"
}

skip() {
  echo "$1: skipped. $2"
  printf '### %s: skipped\n\n%s\n\n' "$1" "$2" >>"$summary"
}

printf '## Work Breakdown Gate\n\n' >>"$summary"

out="$("${cli[@]}" check "$WBS_DIR" 2>&1)"
record check $? "$out"

# The key may be quoted. drift and closes read the parsed file and refuse a
# tree with no baseline themselves, so this test only chooses the message.
if ! grep -Eq "^[\"']?baseline[\"']?[[:space:]]*:" "$WBS_DIR/tree.yaml" 2>/dev/null; then
  record baseline 1 "tree.yaml has no baseline, so the shape is not approved yet. drift and closes apply once it is approved and the issues exist."
else
  if [ "${DRIFT:-true}" = "true" ]; then
    out="$("${cli[@]}" drift "$WBS_DIR" --repo "$REPO" 2>&1)"
    record drift $? "$out"
  else
    skip drift "The caller turned it off."
  fi

  exempt="$(jq -rn --argjson labels "${LABELS:-[]}" --arg list "${EXEMPT:-}" '
    ($list | split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != ""))) as $e
    | [($labels // [])[] | select(. as $l | $e | index($l))] | join(", ")')"
  if [ -z "${PR:-}" ]; then
    skip closes "This run is not for a pull request."
  elif [ -n "$exempt" ]; then
    skip closes "The pull request carries an exempt label: $exempt."
  else
    out="$("${cli[@]}" closes "$WBS_DIR" --repo "$REPO" --pr "$PR" 2>&1)"
    record closes $? "$out"
  fi
fi

if [ "$findings" -eq 0 ]; then
  echo "Every rule passed." | tee -a "$summary"
  exit 0
fi
if [ "$mode" = "report" ]; then
  echo "$findings rule(s) failed. The gate is in report mode, so the job passes." | tee -a "$summary"
  exit 0
fi
echo "$findings rule(s) failed. What each rule needs: https://github.com/lekman/ai-toolkit/blob/main/packages/wbs-gate/README.md#the-gate-in-ci" | tee -a "$summary"
exit 1
