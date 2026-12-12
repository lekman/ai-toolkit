# Catalog

[ai-toolkit](../../README.md) / [Plugins](../README.md)

Keep a catalog file in each repository that says what the repository is: its
system, the components in it, the APIs they provide and the cloud resources
their infrastructure code declares. A service that reads the file from every
repository can then show one map of the platform.

The file holds only what code cannot show, plus a generated list of what it
can. A script reads the code and writes the generated part. The
[generate](skills/generate/SKILL.md) skill runs it, asks you for the rest
(such as an owner) and marks your answers so the next run keeps them.

```text
/plugin install catalog@ai-toolkit
/catalog:generate
```

## The File

`.github/catalog.yaml`, with the schema URL on its first line:

```yaml
# yaml-language-server: $schema=https://example.com/schemas/catalog/v1.json
apiVersion: catalog.example.com/v1
entities:
  - ref: system:harbour
    kind: system
    title: Harbour
    source: operator
    owner: "@acme/harbour-team"
  - ref: component:ledger-service
    kind: component
    title: Ledger Service
    source: generated
    type: service
    path: services/ledger
    system: system:harbour
    owner: "@acme/harbour-team"
    links:
      - rel: providesApi
        to: api:ledger-api
```

Every entry has a `ref` (`kind:slug`, lowercase kebab), a `kind` and a
`source`. `source: generated` entries are rewritten on each run;
`source: operator` entries are never touched.

## The Schema Decides the Format

The catalog's format belongs to the organisation that reads the files, and
its JSON Schema says what the format is. The script reads that schema to
learn which kinds of entry, which fields, which values and which link types
are allowed, and which fields each kind requires. It then writes only what
the schema allows: with no `resource` kind in the schema, it writes no
resources, and with no `provisions` link type, it writes no such links. A
required field the code cannot show is named in a note, for you to add.

The script takes the schema from `--schema` or the `REPO_CATALOG_SCHEMA`
variable, then from the URL on the file's first line. With none, it uses a
small invented [default schema](../../packages/repo-catalog/schema/default.schema.json)
with four kinds (`system`, `component`, `api`, `resource`). The
[package README](../../packages/repo-catalog/README.md) lists the schema
shapes it reads.

## What the Script Reads

Only files git tracks, so worktree copies and build output are left out.

| Source                                           | Gives                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------- |
| `package.json` workspaces, `pnpm-workspace.yaml` | one component per package                                             |
| A package's dependencies and `bin`               | its type: website, tool, library, tests                               |
| `Dockerfile`, `Containerfile`                    | a service, or a component of its own outside any package              |
| OpenAPI and Swagger files                        | an API, linked from the component that holds it                       |
| Pulumi, CDK, Terraform, Bicep                    | stores, queues and compute; role assignments and secrets are left out |
| Workflows                                        | evidence that a component is built or deployed                        |
| `README.md`, `CODEOWNERS`                        | the system's title and owner                                          |

## Keeping It Current

`check` fails when the file breaks its schema, or when a component was added
or removed in code without an entry. Run it in CI on every pull request. A
repository that uses the catalog does not hold the script, so fetch the
bundle at a fixed commit of this repository first:

```bash
curl -fsSL -o repo-catalog.mjs \
  https://raw.githubusercontent.com/lekman/ai-toolkit/<commit>/plugins/catalog/scripts/repo-catalog.mjs
node repo-catalog.mjs check .
```

Pin `<commit>` to a full commit SHA, so a change here cannot change your
check without a pull request of your own.

The script is TypeScript in [packages/repo-catalog](../../packages/repo-catalog/README.md),
bundled to one file that runs under Node.
