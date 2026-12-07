# day-report

The contract of the day file of the
[commander plugin](../../plugins/commander/README.md), as a JSON Schema. A
day file holds one day's morning brief, evening wrap and stand-up, and it is
what another tool reads to show the same data. Not published to npm.

The plugin is installed by copying its folder and runs with no dependencies.
The schema is therefore made here, where the tools are, and committed in the
plugin beside the types it comes from.

| Part                 | Path                                            |
| -------------------- | ----------------------------------------------- |
| The contract's types | `plugins/commander/scripts/day/contract.ts`     |
| The schema           | `plugins/commander/scripts/day/day.schema.json` |
| The export command   | `plugins/commander/scripts/day/export.ts`       |
| The schema's maker   | `scripts/schema.system.ts`                      |
| Tests                | `tests/schema.test.ts`                          |

## Change the Contract

```sh
cd packages/day-report
bun run schema   # writes day.schema.json from contract.ts
bun run check    # typecheck and tests
```

Change the types in `contract.ts`, or in the modules they use, then run
`bun run schema` and commit the schema with the change. A test fails when the
committed schema is not what the types give.

Raise `CONTRACT_VERSION` in `contract.ts` when a field is removed, renamed or
changes its meaning. A new optional field does not change the version, and
the schema accepts fields it does not know for that reason.

The schema accepts a file with no version or with the current one, and no
other. `atVersion()` refuses a day stored at another version, so `writeDay`
and the export command never put the current number on a day whose fields
may have other names. The pull request that raises the version adds the code
that brings a stored day forward.

## Private Parts

Four parts of a day file are private. `wrap.admin`, the Admin session's
finance pack, and `brief.adminActions`, what to act on in the accounts, hold
money. `wrap.summary` names the money in short when Admin sent it. `links`
leads to the archived pages, which show all of it. The four are listed in
`PRIVATE_PARTS` in `contract.ts` and under `x-private` in the schema, as JSON
Pointers.

`withoutPrivate()` gives a day with the finance pack set to `null` and the
other three left out. The export command uses it unless `--private` is
given. Run it from the root of the repository:

```sh
bun plugins/commander/scripts/day/export.ts --date 2026-03-12
```

The tests check that the result holds none of the figures of the made-up
finance pack and still fits the schema.

## Made-Up Data Only

This repository is public. The tests use the made-up days in
`plugins/commander/scripts/day/fixtures/`, and no real day file may be added
as a fixture.
