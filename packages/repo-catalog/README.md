# repo-catalog

[ai-toolkit](../../README.md) / [Packages](../README.md)

Write and check a repository's catalog file: its system, components, APIs and
resources, read from the code. The [catalog plugin](../../plugins/catalog/README.md)
explains the file and runs this CLI from its skill.

```text
repo-catalog infer    [dir] [--json]
repo-catalog generate [dir] [--file F] [--out F] [--schema-url U] [--api-version V] [--dry-run]
repo-catalog check    [dir] [--file F] [--schema P|U]
```

- `infer` lists what the code shows, with the file behind each find.
- `generate` writes or refreshes the file (default `.github/catalog.yaml`).
  Operator entries stay as they are.
- `check` fails on schema errors, and on components added or removed in code
  without a catalog entry. The schema is fetched from the URL on the file's
  first line, or from `--schema`. Draft 2020-12 and draft-07 both work.

`REPO_CATALOG_SCHEMA_URL` and `REPO_CATALOG_API_VERSION` stand in for the two
flags. Exit codes: 0 ok, 1 the check failed or a step could not run, 2 usage.

## Layout

- `src/inventory`: reads the repository through `git ls-files` and lists
  components, APIs and resources with their evidence.
- `src/catalog`: turns the inventory into entities, merges them into the file
  without touching operator entries, compares the file with the code, and
  checks the schema.
- `src/commands`: the three commands, with their I/O passed in.

`bun run build` writes `dist/cli.js` and the plugin's committed bundle;
`bun build.ts --check` fails when that bundle is out of date. Build with the
Bun version CI uses, or the check fails on a byte difference.

The package is private until its first release.
