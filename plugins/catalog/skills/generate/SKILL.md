---
name: generate
description: Write or refresh a repository's catalog file (.github/catalog.yaml) from its code, ask the operator only for what the code cannot show, and check that the file passes its schema and matches the code. Use when the user says "/catalog:generate", "catalog this repo", "refresh the catalog", "update catalog.yaml", or "check the catalog".
argument-hint: "[repo folder] [--out file]"
user-invocable: true
---

# Generate the Catalog File

Write or refresh `.github/catalog.yaml` for one repository. The script reads
the code; you ask the operator only for what the code cannot show, and write
those answers as operator entries so the next run keeps them.

```bash
CATALOG="node ${CLAUDE_PLUGIN_ROOT}/scripts/repo-catalog.mjs"
```

## Step 1: See What the Code Shows

```bash
$CATALOG infer <repo>
```

It lists the system, each component with its type and the files behind it,
each OpenAPI file, and the stores and compute that infrastructure code
declares. It reads only files git tracks. Read the list for anything wrong:
a test helper taken for a library, a resource that is only wiring. Note them
for Step 3.

## Step 2: Write or Refresh the File

A new file needs the schema URL for its first line and the `apiVersion`. Take
both from the organisation's platform file or an existing catalog file in a
sibling repository. Ask the operator only when neither has them.

```bash
$CATALOG generate <repo> --schema-url <url> --api-version <version>
```

A rerun needs neither flag; it keeps the file's own. `--out <file>` writes
somewhere else, such as a scratch folder, and leaves the repository alone.
`--dry-run` prints the file instead of writing it.

The script prints what it added, updated and removed. Entries marked
`source: operator` are never changed. A generated entry is rewritten on each
run, and keeps any field the script does not write, such as `cell`.

## Step 3: Ask for What the Code Cannot Show

Read the file, then ask the operator with AskUserQuestion, at most four
questions at a time, only about what is missing:

- **The system's owner**, when the script printed "no owner found".
- **The cell** of each component, from the cells in the organisation's
  platform file. A repository refers to the organisation's domains and cells;
  it never defines them.
- **Lifecycle** (`planned`, `beta`, `production`), when the operator wants it.
- **Corrections** from Step 1.

Write each answer into its entry and set that entry's `source: operator`, so
the next run leaves it alone. A component whose ref you change by hand no
longer matches the code, and `check` reports it; keep the generated ref.

## Step 4: Check

```bash
$CATALOG check <repo>
```

It fails when the file breaks its schema, which it fetches from the URL on
the file's first line, or when a component was added or removed in code
without a matching entry. Fix what it reports, and run it again until it
passes.

## Rules

- Write only the catalog file. Do not commit or push unless the operator asks.
- Never put requirements, tests or status in the file. Those come from
  issues, CI and the hosted service that reads the file.
- Never invent an owner, a cell or a domain. Ask, or leave it out.
