import { expect, test } from "bun:test";

import { Commands, type ICommandIo } from "../src/commands";
import { harbourRepo } from "./fixtures";
import { MemoryStore } from "./mocks/memory-store";

const URL = "https://example.com/catalog/v1.json";
const schema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  required: ["apiVersion", "entities"],
  type: "object",
};

function io(
  store = new MemoryStore({}, { [URL]: schema }),
  repo = harbourRepo(),
) {
  const lines: string[] = [];
  const value: ICommandIo = {
    env: {
      REPO_CATALOG_API_VERSION: "catalog.example.com/v1",
      REPO_CATALOG_SCHEMA_URL: URL,
    },
    err: (l) => lines.push(l),
    out: (l) => lines.push(l),
    repo: () => repo,
    store,
  };
  return { io: value, lines, store };
}

test("generate writes the file, and check then passes", async () => {
  const t = io();
  expect(await Commands.run(["generate", "/r"], t.io)).toBe(0);
  expect(Object.keys(t.store.files)).toEqual(["/r/.github/catalog.yaml"]);
  expect(t.lines[0]).toBe(
    "wrote /r/.github/catalog.yaml: 9 added, 0 updated, 0 removed, 0 operator entries kept",
  );
  t.lines.length = 0;
  expect(await Commands.run(["check", "/r"], t.io)).toBe(0);
  expect(t.lines).toEqual([
    `schema: ok (${URL})`,
    "components: ok, the catalog matches the code",
  ]);
});

test("generate --out writes elsewhere and --dry-run writes nothing", async () => {
  const t = io();
  expect(
    await Commands.run(
      ["generate", "/r", "--out", "/scratch/harbour.yaml"],
      t.io,
    ),
  ).toBe(0);
  expect(Object.keys(t.store.files)).toEqual(["/scratch/harbour.yaml"]);
  const d = io();
  expect(await Commands.run(["generate", "/r", "--dry-run"], d.io)).toBe(0);
  expect(Object.keys(d.store.files)).toEqual([]);
  expect(d.lines[0]).toStartWith("# yaml-language-server: $schema=");
});

test("check fails on a new component, and on a schema it cannot load", async () => {
  const t = io();
  await Commands.run(["generate", "/r"], t.io);
  const grown = io(
    t.store,
    harbourRepo({
      "packages/new/package.json": JSON.stringify({ name: "fresh" }),
    }),
  );
  expect(await Commands.run(["check", "/r"], grown.io)).toBe(1);
  expect(grown.lines).toContain(
    "  component:fresh: the code has this component in packages/new, and the catalog has no entry for it",
  );
  const noSchema = io(new MemoryStore(t.store.files));
  expect(await Commands.run(["check", "/r"], noSchema.io)).toBe(1);
  expect(noSchema.lines[0]).toBe(
    `schema: FAIL, Could not fetch the schema from ${URL}: HTTP 404`,
  );
});

test("check without a file, and bad arguments", async () => {
  const t = io();
  expect(await Commands.run(["check", "/r"], t.io)).toBe(1);
  expect(await Commands.run(["publish"], t.io)).toBe(2);
  expect(await Commands.run(["generate", "--out"], t.io)).toBe(2);
  expect(await Commands.run(["infer", "a", "b"], t.io)).toBe(2);
});

test("a flag that needs a value does not take the next flag as it", async () => {
  const t = io();
  expect(
    await Commands.run(["generate", "/r", "--out", "--dry-run"], t.io),
  ).toBe(2);
  expect(Object.keys(t.store.files)).toEqual([]);
});

test("a catalog that exists and cannot be read is never replaced", async () => {
  const store = new MemoryStore({}, { [URL]: schema });
  store.read = () => {
    throw new Error("EACCES: permission denied");
  };
  store.write = () => {
    throw new Error("must not write");
  };
  const t = io(store);
  expect(await Commands.run(["generate", "/r"], t.io)).toBe(1);
  expect(t.lines).toEqual(["repo-catalog: EACCES: permission denied"]);
  expect(await Commands.run(["check", "/r"], t.io)).toBe(1);
  expect(t.lines[1]).toBe("repo-catalog: EACCES: permission denied");
});

test("infer lists the finds with their evidence", async () => {
  const t = io();
  expect(await Commands.run(["infer", "/r"], t.io)).toBe(0);
  expect(t.lines[0]).toBe(
    "system harbour: Harbour Ledger, owner @acme/harbour-team",
  );
  expect(t.lines).toContain(
    "resource ledger-store (pulumi azure.dbforpostgresql.FlexibleServer): infra/index.ts",
  );
});

test("the plugin's committed bundle matches the source", () => {
  const check = Bun.spawnSync(["bun", "build.ts", "--check"], {
    cwd: `${import.meta.dir}/..`,
  });
  expect(check.stderr.toString()).toBe("");
  expect(check.exitCode).toBe(0);
});

test("the bundle runs under Node", () => {
  const run = Bun.spawnSync([
    "node",
    `${import.meta.dir}/../../../plugins/catalog/scripts/repo-catalog.mjs`,
    "help",
  ]);
  expect(run.exitCode).toBe(2);
  expect(run.stderr.toString()).toStartWith("repo-catalog: write and check");
});
