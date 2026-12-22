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
both from an existing catalog file in a sibling repository, or from where the
organisation documents its catalog. Ask the operator only when neither has
them.

```bash
$CATALOG generate <repo> --schema-url <url> --api-version <version>
```

The script loads that schema and writes only the kinds, fields and link types
it allows. When the URL cannot be loaded yet, it says so and follows its
built-in default schema; pass `--schema <file>` to use a local copy instead.

A rerun needs neither flag; it keeps the file's own. `--out <file>` writes
somewhere else, such as a scratch folder, and leaves the repository alone;
remember that path for Step 4. `--dry-run` prints the file instead of
writing it.

The script prints what it added, updated and removed. Entries marked
`source: operator` are never changed. A generated entry is rewritten on each
run, and keeps any field the script does not write.

## Step 3: Ask for What the Code Cannot Show

Read the file, then ask the operator with AskUserQuestion, at most four
questions at a time, only about what is missing:

- **Each field the script named in a note** as required by the schema and
  not shown by the code. Offer the values the schema allows for that field,
  or values used in sibling repositories' catalog files. A repository refers
  to the organisation's groupings; it never defines them.
- **Other optional fields** the schema defines, when the operator wants them.
- **Corrections** from Step 1.

Add such fields to the entry and leave its
`source` as it is. A generated entry keeps every field the script does not
write, and the script still updates its type and links, and removes it when
the code goes.

Set `source: operator` only to replace a value the script writes, such as a
title, a type or an owner from CODEOWNERS. The script then never changes
that entry again, and `check` no longer reports it when its code goes.

`check` matches a component by its `path` before its `ref`, so a ref changed
by hand still matches while the path stays. Keep the generated ref anyway,
unless the operator wants another, so the entry and the code keep one name.

## Step 4: Check

```bash
$CATALOG check <repo>                 # the file in the repository
$CATALOG check <repo> --file <out>    # the file Step 2 wrote with --out
```

If Step 2 used `--schema <file>` because the URL could not be loaded, pass
the same `--schema <file>` to `check` too, with or without `--file`.
Otherwise `check` fetches the URL and fails.

It fails when the file breaks its schema, which it fetches from the URL on
the file's first line, or when a component was added or removed in code
without a matching entry. Fix what it reports, and run it again until it
passes. After three fixes that leave the same failure, stop and report what
it still says.

## Rules

- Write only the catalog file. Do not commit or push unless the operator asks.
- Never put requirements, tests or status in the file. Those come from
  issues, CI and the hosted service that reads the file.
- Never invent an owner or a value for a field the schema requires. Ask, or
  leave it out and let `check` report it.
