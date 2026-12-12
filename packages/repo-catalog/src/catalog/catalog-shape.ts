import type {
  CatalogShape,
  Entity,
  KindShape,
  Link,
  MissingFields,
} from "./types";

type Node = Record<string, unknown>;

/** Fields the tool needs on every entry, whatever the schema says. */
const CORE_FIELDS = new Set(["kind", "ref", "source"]);

/**
 * Reads a catalog schema to learn which kinds, fields, values and link types
 * it allows, and fits generated entities to it.
 *
 * It reads the entity schema at `properties.entities.items` (through `$ref`)
 * and these shapes inside it:
 *
 * - `properties.kind` with `enum` or `const`: the kinds.
 * - `oneOf` or `anyOf` branches, each with `properties.kind.const`: one kind
 *   each, with that branch's fields, required fields and values.
 * - `allOf` entries with `if: { properties: { kind: { const } } }` and a
 *   `then`: what the `then` adds for that kind.
 * - `properties.links.items.properties.rel` with `enum` or `const`: the link
 *   types.
 * - `additionalProperties: false` or `unevaluatedProperties: false`: the
 *   fields are limited to the ones named.
 *
 * Anything it cannot read, it treats as allowed, and the schema check reports
 * what is wrong.
 */
export class CatalogShapes {
  /** The shape a schema allows. A schema with no entity list allows anything. */
  static fromSchema(schema: Node): CatalogShape {
    const root = schema;
    const entities = CatalogShapes.deref(
      root,
      CatalogShapes.prop(root, "entities"),
    );
    const entity = CatalogShapes.deref(root, entities?.items);
    if (!entity) return { base: CatalogShapes.open(), byKind: {}, kinds: null };

    const base = CatalogShapes.read(root, entity);
    const byKind: Record<string, KindShape> = {};
    const add = (kinds: string[], shape: KindShape) => {
      for (const k of kinds)
        byKind[k] = byKind[k] ? CatalogShapes.join(byKind[k], shape) : shape;
    };
    for (const key of ["oneOf", "anyOf"]) {
      const branches = entity[key];
      if (!Array.isArray(branches)) continue;
      for (const b of branches) {
        const branch = CatalogShapes.deref(root, b);
        if (!branch) continue;
        const kinds = CatalogShapes.values(
          CatalogShapes.deref(root, CatalogShapes.prop(branch, "kind")),
        );
        if (kinds) add(kinds, CatalogShapes.read(root, branch));
      }
    }
    for (const part of CatalogShapes.list(entity.allOf)) {
      const cond = CatalogShapes.deref(root, part);
      const ifNode = CatalogShapes.deref(root, cond?.if);
      const thenNode = CatalogShapes.deref(root, cond?.then);
      const kinds = CatalogShapes.values(
        CatalogShapes.deref(root, ifNode && CatalogShapes.prop(ifNode, "kind")),
      );
      if (kinds && thenNode) add(kinds, CatalogShapes.read(root, thenNode));
    }

    const named = base.values.kind ?? [];
    const kinds = [...new Set([...named, ...Object.keys(byKind)])];
    return { base, byKind, kinds: kinds.length > 0 ? kinds : null };
  }

  /**
   * The entities with only what the shape allows: entities of a kind it does
   * not allow are left out, and so are fields it does not name, values not in
   * a field's list, links of a type it does not allow, and any field or link
   * that points at an entity that was left out.
   */
  static fit(entities: Entity[], shape: CatalogShape): Entity[] {
    const kept = entities.filter(
      (e) => shape.kinds === null || shape.kinds.includes(e.kind),
    );
    const gone = new Set(
      entities.filter((e) => !kept.includes(e)).map((e) => e.ref),
    );
    return kept.map((e) => {
      const k = CatalogShapes.forKind(shape, e.kind);
      const out = { kind: e.kind, ref: e.ref } as Entity;
      for (const [field, value] of Object.entries(e)) {
        if (CORE_FIELDS.has(field)) {
          out[field] = value;
          continue;
        }
        if (k.fields !== null && !k.fields.includes(field)) continue;
        if (typeof value === "string") {
          const allowed = k.values[field];
          if (allowed && !allowed.includes(value)) continue;
          if (gone.has(value)) continue;
        }
        if (field === "links" && Array.isArray(value)) {
          const links = (value as Link[]).filter(
            (l) =>
              (k.rels === null || k.rels.includes(l.rel)) && !gone.has(l.to),
          );
          if (links.length > 0) out.links = links;
          continue;
        }
        out[field] = value;
      }
      return out;
    });
  }

  /** What the shape allows for one kind: the base, with the kind's own rules on top. */
  static forKind(shape: CatalogShape, kind: string): KindShape {
    const own = shape.byKind[kind];
    return own ? CatalogShapes.join(shape.base, own) : shape.base;
  }

  /** Entities that lack fields their kind requires. */
  static missing(entities: Entity[], shape: CatalogShape): MissingFields[] {
    const out: MissingFields[] = [];
    for (const e of entities) {
      const fields = CatalogShapes.forKind(shape, e.kind).required.filter(
        (f) => e[f] === undefined,
      );
      if (fields.length > 0) out.push({ fields, ref: e.ref });
    }
    return out;
  }

  /** Two shapes as one: their fields and requirements together, the second's values and link types winning. */
  private static join(a: KindShape, b: KindShape): KindShape {
    return {
      fields:
        a.fields === null && b.fields === null
          ? null
          : [...new Set([...(a.fields ?? []), ...(b.fields ?? [])])],
      rels: b.rels ?? a.rels,
      required: [...new Set([...a.required, ...b.required])],
      values: { ...a.values, ...b.values },
    };
  }

  /** A node, following a local `$ref` such as "#/$defs/entity". */
  private static deref(root: Node, node: unknown): Node | undefined {
    let n = node;
    for (let i = 0; i < 10 && CatalogShapes.isNode(n); i++) {
      const ref = n.$ref;
      if (typeof ref !== "string" || !ref.startsWith("#")) return n;
      n = ref
        .slice(1)
        .split("/")
        .filter(Boolean)
        .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
        .reduce<unknown>(
          (at, p) => (CatalogShapes.isNode(at) ? at[p] : undefined),
          root,
        );
    }
    return CatalogShapes.isNode(n) ? n : undefined;
  }

  private static isNode(n: unknown): n is Node {
    return typeof n === "object" && n !== null && !Array.isArray(n);
  }

  private static list(n: unknown): unknown[] {
    return Array.isArray(n) ? n : [];
  }

  private static open(): KindShape {
    return { fields: null, rels: null, required: [], values: {} };
  }

  private static prop(node: Node, name: string): unknown {
    const props = node.properties;
    return CatalogShapes.isNode(props) ? props[name] : undefined;
  }

  /** What one schema node says about an entity, with its plain `allOf` parts. */
  private static read(root: Node, node: Node): KindShape {
    const props = CatalogShapes.isNode(node.properties) ? node.properties : {};
    const closed =
      node.additionalProperties === false ||
      node.unevaluatedProperties === false;
    const values: Record<string, string[]> = {};
    for (const [field, p] of Object.entries(props)) {
      const v = CatalogShapes.values(CatalogShapes.deref(root, p));
      if (v) values[field] = v;
    }
    const links = CatalogShapes.deref(root, props.links);
    const link = CatalogShapes.deref(root, links?.items);
    const rels = CatalogShapes.values(
      CatalogShapes.deref(root, link && CatalogShapes.prop(link, "rel")),
    );
    let shape: KindShape = {
      fields: closed ? Object.keys(props) : null,
      rels: rels ?? null,
      required: CatalogShapes.list(node.required).filter(
        (r): r is string => typeof r === "string",
      ),
      values,
    };
    for (const part of CatalogShapes.list(node.allOf)) {
      const p = CatalogShapes.deref(root, part);
      if (p && p.if === undefined)
        shape = CatalogShapes.join(shape, CatalogShapes.read(root, p));
    }
    return shape;
  }

  /** The string values an `enum` or `const` allows, or undefined when it names none. */
  private static values(node: Node | undefined): string[] | undefined {
    if (!node) return undefined;
    if (typeof node.const === "string") return [node.const];
    if (Array.isArray(node.enum)) {
      const v = node.enum.filter((x): x is string => typeof x === "string");
      return v.length > 0 ? v : undefined;
    }
    return undefined;
  }
}
