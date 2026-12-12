import { MemoryRepo } from "./mocks/memory-repo";

const pkg = (o: Record<string, unknown>) => JSON.stringify(o);

/** A made-up workspace repository with one of each kind of thing. */
export function harbourRepo(extra: Record<string, string> = {}): MemoryRepo {
  return new MemoryRepo("harbour", {
    ".github/CODEOWNERS":
      "# owners\n*       @acme/harbour-team @someone\n/docs/ @acme/writers\n",
    ".github/workflows/deploy.yml":
      "jobs:\n  api:\n    steps:\n      - run: docker build services/ledger\n",
    "README.md": "# Harbour `Ledger`\n\nText.\n",
    "apps/portal/package.json": pkg({
      dependencies: { astro: "5" },
      name: "@acme/portal",
    }),
    "apps/portal/src/index.astro": "",
    "infra/index.ts": [
      'const db = new azure.dbforpostgresql.FlexibleServer("ledger-store", {});',
      'new azure.authorization.RoleAssignment("reader", {});',
      'new azure.keyvault.Secret("api-key", {});',
      "new azure.storage.StorageAccount(`${prefix}-files`, {});",
    ].join("\n"),
    "infra/package.json": pkg({
      dependencies: { "@pulumi/azure-native": "3" },
      name: "harbour-infra",
    }),
    "node_modules/x/package.json": pkg({ name: "x" }),
    "package.json": pkg({
      description: "Ships ledgers",
      name: "harbour",
      workspaces: ["apps/*", "packages/*", "services/*", "infra", "tests"],
    }),
    "packages/cli/package.json": pkg({
      bin: { harbour: "dist/cli.js" },
      name: "@acme/harbour-cli",
    }),
    "packages/core/package.json": pkg({
      description: "Shared types",
      name: "@acme/core",
    }),
    "services/ledger/Dockerfile": "FROM node",
    "services/ledger/openapi.yaml":
      "openapi: 3.1.0\ninfo:\n  title: Ledger API\n  description: Reads and writes ledgers\n",
    "services/ledger/package.json": pkg({ name: "@acme/ledger-service" }),
    "tests/package.json": pkg({ name: "harbour-tests" }),
    ...extra,
  });
}
