# repo-catalog

[ai-toolkit](../../README.md) / [Packages](../README.md)

Write and check a repository's catalog file: its system, components, APIs and
resources, read from the code. The [catalog plugin](../../plugins/catalog/README.md)
explains the file and runs this CLI from its skill.

```text
repo-catalog infer    [dir] [--json]
repo-catalog generate [dir] [--file F] [--out F] [--schema P|U] [--schema-url U] [--api-version V] [--dry-run]
repo-catalog check    [dir] [--file F] [--schema P|U]
```

- `infer` lists what the code shows, with the file behind each find.
- `generate` writes or refreshes the file (default `.github/catalog.yaml`).
  Entries marked `source: operator` stay as they are. Entries marked
  `source: generated` are rewritten, so an edit to a value the script writes
  needs `source: operator` to last. A field the script does not write, such
  as an owner added by hand, survives on a generated entry.
- `check` fails on schema errors, and on components added or removed in code
  without a catalog entry. It does not report an operator entry whose code
  has gone. The schema is fetched from `--schema` or `REPO_CATALOG_SCHEMA`,
  then from the URL on the file's first line; with none, the built-in
  default is used and the first line of output says so. Draft 2020-12 and
  draft-07 both work.

## The Schema Sets the Format

The script knows nothing of any one organisation's catalog. It reads what it
can from the code as systems, components, APIs and resources, and then fits
that to the schema: it drops kinds, fields, values and link types the schema
does not allow, and any field or link that points at an entry it dropped.
After a run, `generate` names each entry that lacks a field the schema
requires.

It reads these shapes in the entity schema, found at
`properties.entities.items` through any local `$ref`:

| Shape                                                                       | Read as                                                                      |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `properties.kind` with `enum` or `const`                                    | the kinds                                                                    |
| `oneOf` or `anyOf` branches with `properties.kind.const`                    | alternatives for that kind; when every branch names a kind, only those kinds |
| `allOf` entries with `if: { properties: { kind: { const } } }` and a `then` | what the `then` adds for that kind; never a limit on the kinds               |
| `properties.links.items.properties.rel` with `enum` or `const`              | the link types                                                               |
| `properties.<field>` with `enum` or `const`                                 | the values that field allows                                                 |
| `additionalProperties: false`                                               | only the fields its own object names                                         |
| `unevaluatedProperties: false`                                              | only fields named by a rule that applies to the kind                         |
| `required`, on the entity, a branch or a `then`                             | the fields each kind requires                                                |

Rules that apply together narrow each other, so a value must be in every
list that applies. Branches widen, so a value one branch allows is kept.
What it cannot read it treats as allowed, and `check` reports the rest. The
fields `ref`, `kind` and `source` are always written, because a rerun needs
them. A field written by hand on a generated entry is kept on a rerun only
while the schema allows it. The links it writes are `providesApi` (component to API) and
`provisions` (component to resource), each only when the schema allows it.

[schema/default.schema.json](schema/default.schema.json) is a small invented
format, used when no schema is given and by the tests.

A new file needs both `--schema-url` and `--api-version`, or the environment
variables `REPO_CATALOG_SCHEMA_URL` and `REPO_CATALOG_API_VERSION`. A refresh
reads them from the file:

````bash
repo-catalog generate . --schema-url https://example.com/schemas/catalog/v1.json \
  --api-version catalog.example.com/v1
repo-catalog generate .
``` Exit codes: 0 ok, 1 the check failed or a step could not run, 2 usage.

## Layout

- `src/inventory`: reads the repository through `git ls-files` and lists
  components, APIs and resources with their evidence.
- `src/catalog`: turns the inventory into entities, fits them to the
  schema's shape, merges them into the file without touching operator
  entries, compares the file with the code, and checks the schema.
- `src/commands`: the three commands, with their I/O passed in.

`bun run build` writes `dist/cli.js` and the plugin's committed bundle;
`bun build.ts --check` fails when that bundle is out of date. Build with the
Bun version CI uses, or the check fails on a byte difference.

The package is private until its first release.
````
