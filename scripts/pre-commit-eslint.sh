#!/usr/bin/env bash
# Pre-commit: auto-apply ESLint fixes to staged TypeScript/ESM files and
# re-stage them. Unfixable errors block the commit. Wired up as a trunk
# action (see .trunk/trunk.yaml) because trunk owns this repo's git hooks.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

files=()
while IFS= read -r -d '' file; do
  files+=("$file")
done < <(git diff --cached --name-only -z --diff-filter=ACMR -- '*.ts' '*.mts' '*.mjs')

[ ${#files[@]} -eq 0 ] && exit 0

# Fixing and adding a working file would also stage the hunks left out.
for file in "${files[@]}"; do
  if ! git --literal-pathspecs diff --quiet -- "$file"; then
    echo "Unstaged changes in $file. Stage or set them aside before linting." >&2
    exit 1
  fi
done

bunx eslint --fix --no-warn-ignored -- "${files[@]}"
git --literal-pathspecs add -- "${files[@]}"
