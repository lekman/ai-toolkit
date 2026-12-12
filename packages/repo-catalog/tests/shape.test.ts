import { expect, test } from "bun:test";

import {
  CatalogFile,
  CatalogShapes,
  DEFAULT_SCHEMA,
  Entities,
  type Entity,
  SchemaCheck,
} from "../src/catalog";
import { Commands, type ICommandIo } from "../src/commands";
import { Inventories } from "../src/inventory";
import { harbourRepo } from "./fixtures";
import { MemoryStore } from "./mocks/memory-store";

/** An invented format: three kinds in oneOf branches, closed fields, no resources and no "provisions". */
const narrow = {
  $defs: {
    component: {
      additionalProperties: false,
      properties: {
        kind: { const: "component" },
        links: { items: { $ref: "#/$defs/link" }, type: "array" },
        owner: { type: "string" },
        path: { type: "string" },
        ref: { type: "string" },
        source: { enum: ["generated", "operator"] },
        system: { type: "string" },
        title: { type: "string" },
        type: { enum: ["service", "website", "library"] },
        zone: { type: "string" },
      },
      required: ["ref", "kind", "title", "system", "zone"],
    },
    link: {
      properties: { rel: { enum: ["providesApi", "dependsOn"] } },
      required: ["rel", "to"],
    },
    service: {
      additionalProperties: false,
      properties: {
        kind: { const: "api" },
        ref: { type: "string" },
        source: { type: "string" },
        title: { type: "string" },
      },
      required: ["ref", "kind", "title"],
    },
    system: {
      additionalProperties: false,
      properties: {
        kind: { const: "system" },
        owner: { type: "string" },
        ref: { type: "string" },
        source: { type: "string" },
        title: { type: "string" },
      },
      required: ["ref", "kind", "title", "owner"],
    },
  },
  $schema: "https://json-schema.org/draft/2020-12/schema",
  properties: {
    apiVersion: { type: "string" },
    entities: {
      items: {
        oneOf: [
          { $ref: "#/$defs/system" },
          { $ref: "#/$defs/component" },
          { $ref: "#/$defs/service" },
        ],
      },
      type: "array",
    },
  },
  required: ["apiVersion", "entities"],
  type: "object",
};

const inventory = () => Entities.fromInventory(Inventories.scan(harbourRepo()));

test("reads kinds, link types and required fields from the default schema", () => {
  const shape = CatalogShapes.fromSchema(DEFAULT_SCHEMA);
  expect(shape.kinds).toEqual(["system", "component", "api", "resource"]);
  const component = CatalogShapes.forKind(shape, "component");
  expect(component.rels).toEqual([
    "providesApi",
    "consumesApi",
    "dependsOn",
    "provisions",
  ]);
  expect(component.required).toEqual([
    "ref",
    "kind",
    "title",
    "system",
    "owner",
  ]);
  expect(CatalogShapes.forKind(shape, "api").required).toEqual([
    "ref",
    "kind",
    "title",
  ]);
});

test("the default schema keeps everything the generator writes", () => {
  const all = inventory();
  const fitted = CatalogShapes.fit(
    all,
    CatalogShapes.fromSchema(DEFAULT_SCHEMA),
  );
  expect(fitted).toEqual(all);
  expect(
    SchemaCheck.validate(DEFAULT_SCHEMA, {
      apiVersion: "x/v1",
      entities: fitted,
    }),
  ).toEqual([]);
});

test("fits entities to a schema's kinds, fields, values and link types", () => {
  const shape = CatalogShapes.fromSchema(narrow);
  expect(shape.kinds).toEqual(["system", "component", "api"]);
  const fitted = CatalogShapes.fit(inventory(), shape);
  expect(fitted.some((e) => e.kind === "resource")).toBe(false);
  const ledger = fitted.find((e) => e.ref === "component:ledger-service");
  expect(ledger).toEqual({
    kind: "component",
    links: [{ rel: "providesApi", to: "api:ledger-api" }],
    owner: "@acme/harbour-team",
    path: "services/ledger",
    ref: "component:ledger-service",
    source: "generated",
    system: "system:harbour",
    title: "Ledger Service",
    type: "service",
  });
  // "infrastructure" is not in the schema's list, and "provisions" is not a link type.
  const infra = fitted.find((e) => e.ref === "component:harbour-infra");
  expect(infra?.type).toBeUndefined();
  expect(infra?.links).toBeUndefined();
  // The api entry has no "type" and no "description" in this schema.
  expect(fitted.find((e) => e.kind === "api")).toEqual({
    kind: "api",
    ref: "api:ledger-api",
    source: "generated",
    title: "Ledger API",
  });
  expect(
    CatalogShapes.missing(fitted, shape).find(
      (m) => m.ref === "component:portal",
    ),
  ).toEqual({ fields: ["zone"], ref: "component:portal" });
});

test("drops a field that points at an entity of a kind the schema lacks", () => {
  const noSystem = {
    properties: {
      entities: {
        items: {
          properties: { kind: { enum: ["component"] } },
        },
      },
    },
  };
  const fitted = CatalogShapes.fit(
    inventory(),
    CatalogShapes.fromSchema(noSystem),
  );
  expect(new Set(fitted.map((e) => e.kind))).toEqual(new Set(["component"]));
  expect(fitted.every((e) => e.system === undefined)).toBe(true);
  expect(fitted.every((e) => e.links === undefined)).toBe(true);
});

test("if/then rules add to a kind and never limit the kinds", () => {
  const conditional = {
    properties: {
      entities: {
        items: {
          allOf: [
            {
              if: { properties: { kind: { const: "team" } } },
              then: { required: ["members"] },
            },
          ],
          properties: { kind: { type: "string" } },
        },
      },
    },
  };
  const shape = CatalogShapes.fromSchema(conditional);
  expect(shape.kinds).toBeNull();
  expect(CatalogShapes.forKind(shape, "team").required).toEqual(["members"]);
  const open = CatalogShapes.fromSchema({ type: "object" });
  expect(open.kinds).toBeNull();
  expect(CatalogShapes.fit(inventory(), open)).toEqual(inventory());
});

const entitySchema = (items: Record<string, unknown>) => ({
  $defs: { "catalog entity": items },
  properties: {
    entities: { items: { $ref: "#/$defs/catalog%20entity" } },
  },
});
const component = (extra: Record<string, unknown>) =>
  ({
    kind: "component",
    ref: "component:a",
    source: "generated",
    title: "A",
    ...extra,
  }) as Entity;

test("branches for the same kind are alternatives, and widen each other", () => {
  const shape = CatalogShapes.fromSchema(
    entitySchema({
      anyOf: [
        {
          properties: {
            kind: { const: "component" },
            lifecycle: { const: "planned" },
          },
        },
        {
          properties: {
            kind: { const: "component" },
            lifecycle: { const: "production" },
          },
        },
      ],
    }),
  );
  expect(shape.kinds).toEqual(["component"]);
  expect(
    CatalogShapes.fitOne(component({ lifecycle: "planned" }), shape).lifecycle,
  ).toBe("planned");
  expect(
    CatalogShapes.fitOne(component({ lifecycle: "retired" }), shape).lifecycle,
  ).toBeUndefined();
});

test("kinds follow both the kind list and the branches", () => {
  const narrowed = CatalogShapes.fromSchema(
    entitySchema({
      oneOf: [
        { properties: { kind: { const: "component" } } },
        { properties: { kind: { const: "team" } } },
      ],
      properties: { kind: { enum: ["system", "component"] } },
    }),
  );
  expect(narrowed.kinds).toEqual(["component"]);
  const unrestricted = CatalogShapes.fromSchema(
    entitySchema({
      oneOf: [
        { properties: { kind: { const: "component" } } },
        { properties: { title: { type: "string" } } },
      ],
    }),
  );
  expect(unrestricted.kinds).toBeNull();
});

test("rules that apply together narrow fields, values and link types", () => {
  const shape = CatalogShapes.fromSchema(
    entitySchema({
      allOf: [
        {
          additionalProperties: false,
          properties: {
            kind: {},
            lifecycle: {},
            links: {},
            ref: {},
            source: {},
            title: {},
          },
        },
        {
          if: { properties: { kind: { const: "component" } } },
          then: {
            properties: {
              lifecycle: { enum: ["production", "retired"] },
              links: {
                items: { properties: { rel: { enum: ["dependsOn"] } } },
              },
            },
            required: ["links"],
          },
        },
      ],
      properties: {
        lifecycle: { enum: ["planned", "production"] },
        links: {
          items: {
            properties: { rel: { enum: ["dependsOn", "providesApi"] } },
          },
        },
        owner: { type: "string" },
      },
    }),
  );
  const fitted = CatalogShapes.fitOne(
    component({
      lifecycle: "retired",
      links: [{ rel: "providesApi", to: "api:x" }],
      owner: "@acme/team",
    }),
    shape,
  );
  // The closed allOf part does not name owner; retired is not in the base list.
  expect(fitted).toEqual({
    kind: "component",
    links: [],
    ref: "component:a",
    source: "generated",
    title: "A",
  });
});

test("unevaluatedProperties allows a field that a matching rule names", () => {
  const shape = CatalogShapes.fromSchema(
    entitySchema({
      allOf: [
        {
          if: { properties: { kind: { const: "component" } } },
          then: { properties: { owner: {} }, required: ["owner"] },
        },
      ],
      properties: { kind: {}, ref: {}, source: {}, title: {} },
      unevaluatedProperties: false,
    }),
  );
  const fitted = CatalogShapes.fitOne(
    component({ owner: "@acme/team", path: "a" }),
    shape,
  );
  expect(fitted.owner).toBe("@acme/team");
  expect(fitted.path).toBeUndefined();
});

test("only reference fields are dropped with the entity they point at", () => {
  const fitted = CatalogShapes.fit(
    [
      { kind: "api", ref: "api:x", title: "X" },
      component({ description: "api:x", system: "api:x" }),
    ],
    CatalogShapes.fromSchema(
      entitySchema({ properties: { kind: { enum: ["component"] } } }),
    ),
  );
  expect(fitted).toEqual([component({ description: "api:x" })]);
});

test("a rerun does not bring back a value the schema rejects", () => {
  const shape = CatalogShapes.fromSchema(
    entitySchema({
      properties: {
        kind: { enum: ["component"] },
        lifecycle: { enum: ["production"] },
      },
    }),
  );
  const old = [
    "apiVersion: x/v1",
    "entities:",
    "  - ref: component:a",
    "    kind: component",
    "    title: A",
    "    source: generated",
    "    lifecycle: experimental",
    "    tags: [kept]",
    "",
  ].join("\n");
  const { text } = CatalogFile.merge(
    `# yaml-language-server: $schema=https://example.com/s.json\n${old}`,
    [component({})],
    {},
    shape,
  );
  expect(text).not.toContain("experimental");
  expect(text).toContain("kept");
});

const URL = "https://example.com/catalog/v1.json";

function io(store: MemoryStore, env: Record<string, string> = {}) {
  const lines: string[] = [];
  const value: ICommandIo = {
    env: {
      REPO_CATALOG_API_VERSION: "catalog.example.com/v1",
      REPO_CATALOG_SCHEMA_URL: URL,
      ...env,
    },
    err: (l) => lines.push(l),
    out: (l) => lines.push(l),
    repo: () => harbourRepo(),
    store,
  };
  return { io: value, lines };
}

test("generate writes only what the schema allows, and names what is missing", async () => {
  const store = new MemoryStore({}, { "/s/narrow.json": narrow });
  const t = io(store, { REPO_CATALOG_SCHEMA: "/s/narrow.json" });
  expect(await Commands.run(["generate", "/r"], t.io)).toBe(0);
  const text = store.files["/r/.github/catalog.yaml"] ?? "";
  expect(text).not.toContain("kind: resource");
  expect(text).not.toContain("provisions");
  expect(t.lines).toContain(
    "  note: component:portal has no zone, which the schema requires and the code does not show. Add it and mark the entry source: operator.",
  );
  t.lines.length = 0;
  expect(await Commands.run(["check", "/r"], t.io)).toBe(1);
  // oneOf reports each branch, so the count says little; the missing "zone" is among them.
  expect(t.lines[0]).toMatch(
    /^schema: FAIL, \d+ problem\(s\) against \/s\/narrow.json$/,
  );
  expect(t.lines).toContain("components: ok, the catalog matches the code");
});

test("generate falls back to the default when the file's schema cannot be loaded", async () => {
  const store = new MemoryStore();
  const t = io(store);
  expect(await Commands.run(["generate", "/r"], t.io)).toBe(0);
  expect(t.lines).toContain(
    `  note: Could not fetch the schema from ${URL}: HTTP 404. The entries follow the built-in default schema.`,
  );
  const named = io(store, { REPO_CATALOG_SCHEMA: "/s/missing.json" });
  expect(await Commands.run(["generate", "/r"], named.io)).toBe(1);
  expect(named.lines).toEqual([
    "repo-catalog: Could not fetch the schema from /s/missing.json: HTTP 404",
  ]);
});

test("check uses the default schema when the file names none", async () => {
  const store = new MemoryStore();
  const t = io(store);
  await Commands.run(["generate", "/r"], t.io);
  const file = "/r/.github/catalog.yaml";
  store.files[file] = (store.files[file] ?? "").split("\n").slice(1).join("\n");
  const c = io(store);
  expect(await Commands.run(["check", "/r"], c.io)).toBe(0);
  expect(c.lines[0]).toBe(
    "schema: ok (the built-in default schema, as the file names none)",
  );
});
