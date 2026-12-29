#!/usr/bin/env bash
#
# Stop a second pull request against the default branch while one of yours is
# still open, and point at `gh stack` instead.
#
# Two open pull requests against the same base are reviewed as though neither
# existed. The second one's diff includes the first one's changes, or conflicts
# with them, and the reviewer has no way to tell which is which. Stacking makes
# the dependency explicit: the second targets the first's branch, so its diff is
# only its own work.
#
# It blocks only when the new branch depends on an open pull request: it
# changes a file that pull request changes, or it holds that pull request's head
# commit. A branch with neither is independent work and goes straight to the
# default branch. The branch is the one --head names, or the checked-out one.
#
# What it cannot read does not block. When the branch's own changes cannot be
# read (it has no commits beyond the default branch, or its ref is not in this
# clone), the guard lets the pull request through. An open pull request whose
# files cannot be read (often a gh token or organisation sign-on that does not
# reach the repository) is not counted as a dependency. Either way the guard
# says what it could not read, in a message shown to the user.
#
# A shared file on the harmless list below (a lockfile, a changelog) does not
# count as an overlap, because two independent branches often both touch one.
# There is no typed way past any other overlap: stack the branch, or take the
# shared edit out of it.
#
# It fails open on purpose. No `gh`, no network, not a GitHub repo, unreadable
# payload — every one of those exits 0. A guard that blocks pull requests when
# it cannot read what it needs is worse than no guard.

set -uo pipefail

# Files that two independent branches often both change. A shared file whose
# name (the last part of its path) is in this list does not make the branch
# depend on the other pull request. Keep the list short: every name here is an
# overlap the guard no longer sees.
harmless=(
  CHANGELOG.md
  bun.lock
  bun.lockb
  package-lock.json
  npm-shrinkwrap.json
  yarn.lock
  pnpm-lock.yaml
)

# Prints the lines of stdin whose file name is not in the harmless list.
not_harmless() {
  local path name h
  while IFS= read -r path; do
    [ -z "$path" ] && continue
    name="${path##*/}"
    for h in "${harmless[@]}"; do
      [ "$name" = "$h" ] && continue 2
    done
    printf '%s\n' "$path"
  done
}

# Let the command through with a message for the user, which Claude Code shows
# when a hook exits 0 with JSON on stdout.
pass_with() {
  jq -cn --arg m "Stack guard: $1" '{systemMessage: $m}' 2>/dev/null
  exit 0
}

payload="$(cat)"
command="$(printf '%s' "$payload" | jq -r '.tool_input.command // empty' 2>/dev/null)"
[ -z "$command" ] && exit 0

# The command as the shell runs it, without heredoc bodies, and with quoted
# text masked (see stack-guard-scan.awk), so `gh pr create` written inside a
# pull request body, a commit message or a JSON string is not taken for the
# command itself.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# macOS awk can split a multibyte character in substr(). Scan ASCII shell
# syntax byte by byte, leaving the rest of the text intact.
bare="$(printf '%s\n' "$command" | LC_ALL=C awk -f "${here}/stack-guard-scan.awk")"
# Match the program at a command boundary, not words handed to echo or
# printf. Assignments, a path, and env, command, exec or sudo with any options
# of their own may come first.
pr_create='(^|[;&|(])[[:space:]]*([^[:space:];&|()]+=[^[:space:];&|()]*[[:space:]]+)*((command|env|exec|sudo)([[:space:]]+[^[:space:];&|()]+)*[[:space:]]+)?([^[:space:];&|()]*/)?gh([[:space:]]+((--repo|-R)[[:space:]]+[^[:space:];&|]+|-[^[:space:]]+))*[[:space:]]+pr[[:space:]]+create'

# Only `gh pr create`. `gh stack submit` opens its pull requests through the
# extension and never reaches this, so stacking is never blocked by the guard
# that asks for it.
printf '%s' "$bare" | grep -Eq "$pr_create" || exit 0

# The hook runs in the session's folder, but the command may `cd` elsewhere
# first, often into another repository. Follow every `cd` before `gh pr create`,
# in order, so git and gh read the repository the pull request is opened from.
# A `cd` that fails here would stop an `&&` chain in the shell too, so the
# guard lets the command through.
before=""
invocation=""
while IFS= read -r line; do
  if [[ $line =~ $pr_create ]]; then
    before+="${line%%"${BASH_REMATCH[0]}"*}"
    invocation="${BASH_REMATCH[0]#*gh}${line#*"${BASH_REMATCH[0]}"}"
    invocation="${invocation%%[;&|)]*}"
    break
  fi
  before+="${line}"$'\n'
done <<<"$bare"
while IFS= read -r part; do
  part="${part#"${part%%[![:space:]]*}"}"
  part="${part#(}"
  part="${part#"${part%%[![:space:]]*}"}"
  [[ $part =~ ^cd([[:space:]]+([^[:space:]]+))?[[:space:]]*$ ]] || continue
  target="${BASH_REMATCH[2]//$'\037'/ }"
  [ -z "$target" ] && target="$HOME"
  case "$target" in "~"*) target="${HOME}${target#\~}" ;; esac
  cd "$target" 2>/dev/null || exit 0
done < <(printf '%s' "$before" | tr ';&|' '\n\n\n')

# A repository flag belongs to this invocation only. Pass it to every gh
# lookup, including the default branch: origin may be a different repository.
default=""
repo_flag='[[:space:]](--repo|-R)([[:space:]]+|=)([^[:space:]/<>]+/[^[:space:]<>]+)'
if [[ $invocation =~ $repo_flag ]]; then
  export GH_REPO="${BASH_REMATCH[3]}"
else
  default="$(git symbolic-ref -q --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')"
fi
[ -z "$default" ] &&
  default="$(gh repo view --json defaultBranchRef -q .defaultBranchRef.name 2>/dev/null)"
[ -z "$default" ] && exit 0

# What this pull request would target. An explicit --base naming something else
# is already a stack, so it passes.
#
# Options are read from the masked command, where blanks inside quotes are the
# unit separator, so "--base" or "--head" written inside a quoted title or body
# is not taken for the option. The value itself may be quoted.
option() {
  printf '%s\n' "$bare" |
    grep -oE "(^|[[:space:]])($1)([[:space:]]+|=)[^[:space:]]+" | head -1 |
    sed -E "s/^[[:space:]]*($1)([[:space:]]+|=)//" | tr -d "\"'"
}
base="$(option '--base|-B')"
[ -z "$base" ] && base="$default"
[ "$base" = "$default" ] || exit 0

most=100
open="$(gh pr list --author @me --state open --base "$default" \
  --json number,title,headRefName,headRefOid --limit "$most" 2>/dev/null)"
[ -z "$open" ] && exit 0
count="$(printf '%s' "$open" | jq 'length' 2>/dev/null || echo 0)"
[ "${count:-0}" -gt 0 ] 2>/dev/null || exit 0

# The branch the pull request is opened from: --head when the command names
# one (an "owner:branch" form keeps the branch), else the checked-out branch.
# A --head branch is read from its local ref, then from origin's.
current="$(git rev-parse --abbrev-ref HEAD 2>/dev/null)"
branch="$(option '--head|-H')"
branch="${branch##*:}"
tip="HEAD"
if [ -n "$branch" ] && [ "$branch" != "$current" ]; then
  if git rev-parse -q --verify "refs/heads/${branch}^{commit}" >/dev/null 2>&1; then
    tip="refs/heads/${branch}"
  elif git rev-parse -q --verify "refs/remotes/origin/${branch}^{commit}" >/dev/null 2>&1; then
    tip="refs/remotes/origin/${branch}"
  else
    tip=""
  fi
fi
[ -z "$branch" ] && branch="$current"

# Which open pull requests this branch depends on: shared files, or their head
# commit inside this branch.
# core.quotePath=false prints names as gh does, not quoted and escaped.
mine=""
[ -n "$tip" ] &&
  mine="$(git -c core.quotePath=false diff --name-only "origin/${default}...${tip}" 2>/dev/null | sort -u)"
[ -z "$mine" ] &&
  pass_with "not checked. The changes of ${branch:-this branch} against origin/${default} could not be read: it has no commits beyond ${default}, or its ref is not in this clone (run git fetch). The pull request was let through without checking it against your ${count} open one(s)."
dependent=""
reasons=""
unread=""
while IFS=$'\t' read -r number head oid; do
  [ -z "$number" ] && continue
  [ "$head" = "$branch" ] && continue
  why=""
  if [ -n "$oid" ] && git cat-file -e "${oid}^{commit}" 2>/dev/null &&
    git merge-base --is-ancestor "$oid" "$tip" 2>/dev/null; then
    why="this branch is built on it"
  else
    theirs="$(gh pr view "$number" --json files -q '.files[].path' 2>/dev/null | sort -u)"
    if [ -z "$theirs" ]; then
      unread="${unread}#${number} "
    else
      shared="$(comm -12 <(printf '%s\n' "$mine") <(printf '%s\n' "$theirs") | not_harmless | grep -c .)"
      [ "${shared:-0}" -gt 0 ] && why="${shared} of the same file(s)"
    fi
  fi
  if [ -n "$why" ]; then
    dependent="${dependent}${number} "
    reasons="${reasons}${number}"$'\t'"${why}"$'\n'
  fi
done < <(printf '%s' "$open" | jq -r '.[] | [.number, .headRefName, (.headRefOid // "")] | @tsv')

# A full page may hide more pull requests than were read, and one of those
# could be the one this branch depends on.
if [ -z "$dependent" ] && [ "$count" -ge "$most" ]; then
  first="$(printf '%s' "$open" | jq -r '.[0].number')"
  dependent="${first} "
  reasons="${first}"$'\t'"you have ${most} or more open pull requests, so not all could be checked"$'\n'
fi

# Pull requests whose files could not be read are not counted, and the user
# is told which ones, with the likely cause.
unread_note=""
[ -n "$unread" ] &&
  unread_note="the files of ${unread% } could not be read, so they were not counted as dependencies. gh may lack access to the repository (its token or organisation single sign-on)."

# Independent of every open pull request: it belongs on the default branch.
if [ -z "$dependent" ]; then
  [ -n "$unread_note" ] && pass_with "$unread_note"
  exit 0
fi

top_number="${dependent%% *}"
top_head="$(printf '%s' "$open" | jq -r --argjson n "$top_number" '.[] | select(.number == $n) | .headRefName')"

{
  echo "Blocked: this branch depends on an open pull request against ${default}."
  echo
  printf '%s' "$open" | jq -r '.[] | "\(.number)\t#\(.number)  \(.title)  [\(.headRefName)]"' |
    while IFS=$'\t' read -r number line; do
      why="$(printf '%s' "$reasons" | awk -F'\t' -v n="$number" '$1 == n { print $2 }')"
      [ -n "$why" ] && echo "  ${line}: ${why}"
    done
  echo
  echo "A second pull request against ${default} is reviewed as though the first"
  echo "did not exist — its diff carries the other's changes or conflicts with them."
  echo
  echo "Stack this work on top instead:"
  echo
  echo "  gh stack init ${top_head}      # once, if #${top_number} is not a stack yet"
  echo "  gh stack add <this-branch>"
  echo "  gh stack submit --auto"
  echo
  echo "Needs the official extension and the repository setting:"
  echo "  gh extension install github/gh-stack"
  echo "  Settings > General > Pull Requests > stacked pull requests"
  echo
  echo "If this branch changes a shared file only in passing, take that edit out"
  echo "of the branch: with no file in common, it is independent and passes."
  if [ -n "$unread_note" ]; then
    echo
    echo "Not counted: ${unread_note}"
  fi
} >&2

exit 2
