import { expect, test } from "bun:test";

import { Inventories } from "../src/inventory";
import { harbourRepo } from "./fixtures";
import { MemoryRepo } from "./mocks/memory-repo";

test("finds each workspace package as a component, with its type", () => {
  const inv = Inventories.scan(harbourRepo());
  expect(inv.components.map((c) => [c.dir, c.name, c.type])).toEqual([
    ["apps/portal", "portal", "website"],
    ["infra", "harbour-infra", "infrastructure"],
    ["packages/cli", "harbour-cli", "tool"],
    ["packages/core", "core", "library"],
    ["services/ledger", "ledger-service", "service"],
    ["tests", "harbour-tests", "tests"],
  ]);
});

test("records the files behind a component", () => {
  const ledger = Inventories.scan(harbourRepo()).components.find(
    (c) => c.dir === "services/ledger",
  );
  expect(ledger?.evidence).toEqual([
    { path: "services/ledger/package.json", reason: "package" },
    { path: "services/ledger/Dockerfile", reason: "container image" },
    {
      path: ".github/workflows/deploy.yml",
      reason: "workflow names the folder",
    },
  ]);
});

test("reads the system from the README, package.json and CODEOWNERS", () => {
  expect(Inventories.scan(harbourRepo()).system).toEqual({
    description: "Ships ledgers",
    name: "harbour",
    owner: "@acme/harbour-team",
    title: "Harbour Ledger",
  });
});

test("finds an OpenAPI file and the component that holds it", () => {
  expect(Inventories.scan(harbourRepo()).apis).toEqual([
    {
      component: "services/ledger",
      description: "Reads and writes ledgers",
      file: "services/ledger/openapi.yaml",
      title: "Ledger API",
    },
  ]);
});

test("keeps stores and compute from infrastructure code, and drops wiring, secrets and computed names", () => {
  expect(Inventories.scan(harbourRepo()).resources).toEqual([
    {
      component: "infra",
      file: "infra/index.ts",
      name: "ledger-store",
      tool: "pulumi",
      type: "azure.dbforpostgresql.FlexibleServer",
    },
  ]);
});

test("reads Terraform, Bicep and CDK", () => {
  expect(
    Inventories.resourcesIn(
      "main.tf",
      'resource "aws_s3_bucket" "uploads" {}\nresource "aws_iam_role" "x" {}',
    ),
  ).toEqual([
    {
      file: "main.tf",
      name: "uploads",
      tool: "terraform",
      type: "aws_s3_bucket",
    },
  ]);
  expect(
    Inventories.resourcesIn(
      "main.bicep",
      "resource queue 'Microsoft.ServiceBus/namespaces/queues@2022-01-01' = {",
    ),
  ).toEqual([
    {
      file: "main.bicep",
      name: "queue",
      tool: "bicep",
      type: "Microsoft.ServiceBus/namespaces/queues",
    },
  ]);
  expect(
    Inventories.resourcesIn("stack.ts", 'new s3.Bucket(this, "Uploads", {});'),
  ).toEqual([
    { file: "stack.ts", name: "Uploads", tool: "cdk", type: "s3.Bucket" },
  ]);
});

test("a repository without workspaces is one component, and a Dockerfile outside it adds another", () => {
  const inv = Inventories.scan(
    new MemoryRepo("site", {
      "deploy/Dockerfile": "FROM nginx",
      "package.json": JSON.stringify({
        dependencies: { astro: "5" },
        name: "site",
      }),
    }),
  );
  expect(inv.components.map((c) => [c.dir, c.type])).toEqual([["", "service"]]);
  const bare = Inventories.scan(
    new MemoryRepo("ops", { "proxy/Dockerfile": "FROM nginx" }),
  );
  expect(bare.components.map((c) => [c.dir, c.name, c.type])).toEqual([
    ["proxy", "proxy", "service"],
  ]);
});

test("reads pnpm workspaces when package.json names none", () => {
  const inv = Inventories.scan(
    new MemoryRepo("p", {
      "lib/a/package.json": JSON.stringify({ name: "a" }),
      "package.json": JSON.stringify({ name: "p" }),
      "pnpm-workspace.yaml": "packages:\n  - lib/*\n",
    }),
  );
  expect(inv.components.map((c) => c.dir)).toEqual(["lib/a"]);
});

test("matches workspace patterns by path segment", () => {
  expect(
    Inventories.matchWorkspaces(
      ["packages/*", "./infra/", "!packages/skip"],
      ["packages/a", "packages/a/b", "infra", "other"],
    ),
  ).toEqual(["packages/a", "infra"]);
  expect(Inventories.matchWorkspaces(["apps/**"], ["apps/a/b"])).toEqual([
    "apps/a/b",
  ]);
});

test("an infrastructure project inside the root package is a component of its own", () => {
  const inv = Inventories.scan(
    new MemoryRepo("ops", {
      "infra/Pulumi.yaml": "name: shared\nruntime: nodejs\n",
      "infra/index.ts": 'new azure.apimanagement.Service("gateway", {});',
      "infra/package.json": JSON.stringify({ name: "ops-infra" }),
      "package.json": JSON.stringify({ name: "ops" }),
      "src/index.ts": 'new azure.storage.StorageAccount("not-infra", {});',
    }),
  );
  expect(inv.components.map((c) => [c.dir, c.name, c.type])).toEqual([
    ["", "ops", "library"],
    ["infra", "shared", "infrastructure"],
  ]);
  expect(inv.resources.map((r) => [r.component, r.name])).toEqual([
    ["infra", "gateway"],
  ]);
});

test("a workspace pattern with '!' removes the folders it matches", () => {
  expect(
    Inventories.matchWorkspaces(
      ["packages/*", "!packages/skip"],
      ["packages/a", "packages/skip"],
    ),
  ).toEqual(["packages/a"]);
});

test("a pattern with many stars in a row matches quickly", () => {
  const start = performance.now();
  expect(
    Inventories.matchWorkspaces(
      [`packages/${"*".repeat(40)}z`],
      [`packages/${"a".repeat(40)}`],
    ),
  ).toEqual([]);
  expect(performance.now() - start).toBeLessThan(100);
});

test("keeps a Terraform key vault and drops its secrets", () => {
  expect(
    Inventories.resourcesIn(
      "main.tf",
      'resource "azurerm_key_vault" "main" {}\nresource "azurerm_key_vault_secret" "pw" {}',
    ).map((r) => r.name),
  ).toEqual(["main"]);
});

test("reads a Pulumi constructor brought in by a named import", () => {
  expect(
    Inventories.resourcesIn(
      "index.ts",
      'import { Bucket } from "@pulumi/aws/s3";\nnew Bucket("uploads", {});',
    ),
  ).toEqual([
    { file: "index.ts", name: "uploads", tool: "pulumi", type: "Bucket" },
  ]);
});

test("an infrastructure project's files are its evidence", () => {
  const inv = Inventories.scan(
    new MemoryRepo("ops", {
      "infra/main.tf": 'resource "aws_s3_bucket" "logs" {}',
    }),
  );
  expect(inv.components[0]?.evidence).toEqual([
    { path: "infra/main.tf", reason: "infrastructure code" },
  ]);
});

test("finds an OpenAPI file written as compact JSON", () => {
  const inv = Inventories.scan(
    new MemoryRepo("p", {
      "api.json":
        '{"openapi":"3.1.0","info":{"title":"Compact API"},"paths":{}}',
      "package.json": JSON.stringify({ name: "p" }),
    }),
  );
  expect(inv.apis.map((a) => a.title)).toEqual(["Compact API"]);
});

test("a file git does not track is not read", () => {
  const repo = new MemoryRepo("ops", { "proxy/Dockerfile": "FROM nginx" });
  const untracked = Object.assign(repo, {
    read: (path: string) =>
      path === "package.json"
        ? JSON.stringify({ name: "stray", description: "x" })
        : null,
  });
  const inv = Inventories.scan(untracked);
  expect(inv.components.map((c) => c.dir)).toEqual(["proxy"]);
  expect(inv.system.description).toBeUndefined();
});
