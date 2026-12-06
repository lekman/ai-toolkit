#!/usr/bin/env python3
"""Apply exact, digest-checked UTF-8 edits without changing any other HTML bytes."""

import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import stat
import tempfile


def apply_replacements(source, replacements):
    if not isinstance(replacements, list) or not replacements:
        raise ValueError("Patch must be a non-empty JSON array of replacements.")

    ranges = []
    for index, item in enumerate(replacements, start=1):
        if not isinstance(item, dict) or set(item) != {"old", "new"}:
            raise ValueError(f"Replacement {index} must have 'old' and 'new' fields.")
        old, new = item["old"], item["new"]
        if not isinstance(old, str) or not old or not isinstance(new, str) or old == new:
            raise ValueError(f"Replacement {index} needs different strings and a non-empty old value.")

        old_bytes = old.encode("utf-8")
        start = source.find(old_bytes)
        if start < 0 or source.find(old_bytes, start + 1) >= 0:
            raise ValueError(f"Replacement {index} must match exactly once in the baseline.")
        ranges.append((start, start + len(old_bytes), new.encode("utf-8")))

    parts = []
    cursor = 0
    for start, end, replacement in sorted(ranges):
        if start < cursor:
            raise ValueError("Replacement ranges overlap.")
        parts.extend((source[cursor:start], replacement))
        cursor = end
    parts.append(source[cursor:])
    return b"".join(parts)


def write_if_current(path, source, updated):
    original_mode = stat.S_IMODE(path.stat().st_mode)
    descriptor, name = tempfile.mkstemp(dir=path.parent, prefix=".slideshow-")
    temp_path = Path(name)
    try:
        with os.fdopen(descriptor, "wb") as output:
            output.write(updated)
        temp_path.chmod(original_mode)
        if path.read_bytes() != source:
            raise ValueError("The file changed during the edit. Read it again and rebase the patch.")
        os.replace(temp_path, path)
    finally:
        temp_path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("deck", type=Path, help="The current HTML deck. Without edit options, print its SHA-256.")
    parser.add_argument("--expect-sha256", help="Digest of the file used to prepare the patch.")
    parser.add_argument("--from-json", type=Path, help="A UTF-8 JSON array of exact old and new strings.")
    parser.add_argument("--dry-run", action="store_true", help="Check the patch and report the new digest without writing.")
    args = parser.parse_args()
    if bool(args.expect_sha256) != bool(args.from_json) or (args.dry_run and not args.from_json):
        parser.error("An edit requires both --expect-sha256 and --from-json.")

    try:
        path = args.deck.resolve(strict=True)
        if path.suffix.lower() not in {".html", ".htm"} or not path.is_file():
            raise ValueError("Choose an existing HTML file.")
        source = path.read_bytes()
        digest = sha256(source).hexdigest()
        if not args.from_json:
            print(digest)
            return

        if args.expect_sha256.lower() != digest:
            raise ValueError("The baseline digest differs. Read the current file and rebase the patch.")
        replacements = json.loads(args.from_json.read_text(encoding="utf-8"))
        updated = apply_replacements(source, replacements)
        if not args.dry_run:
            write_if_current(path, source, updated)
        action = "Validated" if args.dry_run else "Applied"
        print(f"{action} {len(replacements)} replacement(s). New SHA-256: {sha256(updated).hexdigest()}")
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
