import type {
  CatalogShape,
  Entity,
  KindShape,
  Link,
  MissingFields,
  ShapeRule,
} from "./types";

type Node = Record<string, unknown>;

/** Fields the tool needs on every entry, whatever the schema says. */
const CORE_FIELDS = new Set(["kind", "ref", "source"]);
/** Fields whose value is the ref of another entry. */
const REF_FIELDS = new Set(["system"]);
/** The key for branches that name no kind. */
const ANY_KIND = "*";

/**
 * Reads a catalog schema to learn which kinds, fields, values and link types
 * it allows, and fits generated entities to it.
 *
 * It reads the entity schema at `properties.entities.items` (through `$ref`)
 * and these shapes inside it:
 *
 * - `properties.kind` with `enum` or `const`: the kinds.
 * - `oneOf` or `anyOf` branches with `properties.kind.const`: alternatives
 *   for that kind. When every branch names a kind, only those kinds are
 *   allowed.
 * - `allOf` entries with `if: { properties: { kind: { const } } }` and a
 *   `then`: what the `then` adds for that kind. They never limit the kinds.
 * - `properties.links.items.properties.rel` with `enum` or `const`: the link
 *   types.
 * - `additionalProperties: false`: only the fields its own object names.
 *   `unevaluatedProperties: false`: only fields named by a rule that applies
 *   to the kind.
 *
 * Rules that apply together narrow each other; branches widen. Anything it
 * cannot read, it treats as allowed, and the schema check reports the rest.
 */
export class CatalogShapes {
  /**
   * The entities with only what the shape allows: entities of a kind it does
   * not allow are left out, and so are fields it does not allow, values not
   * in a field's list, links of a type it does not allow, and references to
   * an entity that was left out.
   */
  static fit(entities: Entity[], shape: CatalogShape): Entity[] {
    const kept = entities.filter(
      (e) => shape.kinds === null || shape.kinds.includes(e.kind),
    );
    const gone = new Set(
      entities.filter((e) => !kept.includes(e)).map((e) => e.ref),
    );
    return kept.map((e) => CatalogShapes.fitOne(e, shape, gone));
  }

  /** One entity with only what the shape allows for its kind. */
  static fitOne(
    e: Entity,
    shape: CatalogShape,
    gone: Set<string> = new Set(),
  ): Entity {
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
        if (REF_FIELDS.has(field) && gone.has(value)) continue;
      }
      if (field === "links" && Array.isArray(value)) {
        const links = (value as Link[]).filter(
          (l) => (k.rels === null || k.rels.includes(l.rel)) && !gone.has(l.to),
        );
        if (links.length > 0 || k.required.includes("links")) out.links = links;
        continue;
      }
      out[field] = value;
    }
    return out;
  }

  /**
   * What the shape allows for one kind: the base, the kind's `if`/`then`
   * rules, and any one of the branches that can match it.
   */
  static forKind(shape: CatalogShape, kind: string): KindShape {
    const branches = [
      ...(shape.branches[kind] ?? []),
      ...(shape.branches[ANY_KIND] ?? []),
    ];
    const alternatives = (
      branches.length > 0 ? branches : [CatalogShapes.empty()]
    ).map((b) => {
      let rule = CatalogShapes.both(shape.base, b);
      const cond = shape.conditions[kind];
      if (cond) rule = CatalogShapes.both(rule, cond);
      return CatalogShapes.resolve(rule);
    });
    return CatalogShapes.either(alternatives);
  }

  /** The shape a schema allows. A schema with no entity list allows anything. */
  static fromSchema(schema: Node): CatalogShape {
    const root = schema;
    const entities = CatalogShapes.deref(
      root,
      CatalogShapes.prop(root, "entities"),
    );
    const entity = CatalogShapes.deref(root, entities?.items);
    const shape: CatalogShape = {
      base: CatalogShapes.empty(),
      branches: {},
      conditions: {},
      kinds: null,
    };
    if (!entity) return shape;

    shape.base = CatalogShapes.read(root, entity);
    let branchKinds: null | string[] = null;
    for (const key of ["oneOf", "anyOf"]) {
      const list = CatalogShapes.list(entity[key])
        .map((b) => CatalogShapes.deref(root, b))
        .filter((b): b is Node => b !== undefined);
      if (list.length === 0) continue;
      let everyBranchNamesAKind = true;
      const named: string[] = [];
      for (const branch of list) {
        const kinds = CatalogShapes.values(
          CatalogShapes.deref(root, CatalogShapes.prop(branch, "kind")),
        );
        const rule = CatalogShapes.read(root, branch);
        if (!kinds) everyBranchNamesAKind = false;
        for (const k of kinds ?? [ANY_KIND]) {
          (shape.branches[k] ??= []).push(rule);
          if (k !== ANY_KIND) named.push(k);
        }
      }
      if (everyBranchNamesAKind)
        branchKinds = CatalogShapes.intersect(branchKinds, named);
    }
    for (const part of CatalogShapes.list(entity.allOf)) {
      const cond = CatalogShapes.deref(root, part);
      const ifNode = CatalogShapes.deref(root, cond?.if);
      const thenNode = CatalogShapes.deref(root, cond?.then);
      const kinds = CatalogShapes.values(
        CatalogShapes.deref(root, ifNode && CatalogShapes.prop(ifNode, "kind")),
      );
      if (!kinds || !thenNode) continue;
      const rule = CatalogShapes.read(root, thenNode);
      for (const k of kinds) {
        const had = shape.conditions[k];
        shape.conditions[k] = had ? CatalogShapes.both(had, rule) : rule;
      }
    }
    const kinds = CatalogShapes.intersect(
      shape.base.values.kind ?? null,
      branchKinds,
    );
    shape.kinds = kinds === null ? null : [...new Set(kinds)];
    return shape;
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

  /** Two rules that apply together: each narrows the other. */
  private static both(a: ShapeRule, b: ShapeRule): ShapeRule {
    const values: Record<string, string[]> = { ...a.values };
    for (const [field, v] of Object.entries(b.values))
      values[field] = CatalogShapes.intersect(values[field] ?? null, v) ?? v;
    return {
      closed: [...a.closed, ...b.closed],
      declared: [...new Set([...a.declared, ...b.declared])],
      rels: CatalogShapes.intersect(a.rels, b.rels),
      required: [...new Set([...a.required, ...b.required])],
      unevaluated: a.unevaluated || b.unevaluated,
      values,
    };
  }

  /** A node, following a local `$ref` such as "#/$defs/entity". */
  private static deref(root: Node, node: unknown): Node | undefined {
    let n = node;
    for (let i = 0; i < 10 && CatalogShapes.isNode(n); i++) {
      const ref = n.$ref;
      if (typeof ref !== "string" || !ref.startsWith("#")) return n;
      let pointer: string;
      try {
        pointer = decodeURIComponent(ref.slice(1));
      } catch {
        return undefined;
      }
      // "" is the root; "/a//b" has an empty token, which names the key "".
      const tokens = pointer === "" ? [] : pointer.split("/").slice(1);
      n = tokens
        .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
        .reduce<unknown>(
          (at, p) => (CatalogShapes.isNode(at) ? at[p] : undefined),
          root,
        );
    }
    return CatalogShapes.isNode(n) ? n : undefined;
  }

  /** Alternatives, any one of which may match: each widens the other. */
  private static either(shapes: KindShape[]): KindShape {
    const [first, ...rest] = shapes;
    if (!first) return { fields: null, rels: null, required: [], values: {} };
    return rest.reduce<KindShape>(
      (a, b) => ({
        fields:
          a.fields === null || b.fields === null
            ? null
            : [...new Set([...a.fields, ...b.fields])],
        rels:
          a.rels === null || b.rels === null
            ? null
            : [...new Set([...a.rels, ...b.rels])],
        required: a.required.filter((r) => b.required.includes(r)),
        values: Object.fromEntries(
          Object.keys(a.values)
            .filter((f) => b.values[f] !== undefined)
            .map((f) => [
              f,
              [...new Set([...(a.values[f] ?? []), ...(b.values[f] ?? [])])],
            ]),
        ),
      }),
      first,
    );
  }

  private static empty(): ShapeRule {
    return {
      closed: [],
      declared: [],
      rels: null,
      required: [],
      unevaluated: false,
      values: {},
    };
  }

  /** The values in both lists; null stands for "any", so the other list wins. */
  private static intersect(
    a: null | string[],
    b: null | string[],
  ): null | string[] {
    if (a === null) return b;
    if (b === null) return a;
    return a.filter((x) => b.includes(x));
  }

  private static isNode(n: unknown): n is Node {
    return typeof n === "object" && n !== null && !Array.isArray(n);
  }

  private static list(n: unknown): unknown[] {
    return Array.isArray(n) ? n : [];
  }

  private static prop(node: Node, name: string): unknown {
    const props = node.properties;
    return CatalogShapes.isNode(props) ? props[name] : undefined;
  }

  /** The constraints of one schema object, with its plain `allOf` parts. */
  private static read(root: Node, node: Node): ShapeRule {
    const props = CatalogShapes.isNode(node.properties) ? node.properties : {};
    const names = Object.keys(props);
    const values: Record<string, string[]> = {};
    for (const [field, p] of Object.entries(props)) {
      const v = CatalogShapes.values(CatalogShapes.deref(root, p));
      if (v) values[field] = v;
    }
    const links = CatalogShapes.deref(root, props.links);
    const link = CatalogShapes.deref(root, links?.items);
    let rule: ShapeRule = {
      closed: node.additionalProperties === false ? [names] : [],
      declared: names,
      rels:
        CatalogShapes.values(
          CatalogShapes.deref(root, link && CatalogShapes.prop(link, "rel")),
        ) ?? null,
      required: CatalogShapes.list(node.required).filter(
        (r): r is string => typeof r === "string",
      ),
      unevaluated: node.unevaluatedProperties === false,
      values,
    };
    for (const part of CatalogShapes.list(node.allOf)) {
      const p = CatalogShapes.deref(root, part);
      if (p && p.if === undefined)
        rule = CatalogShapes.both(rule, CatalogShapes.read(root, p));
    }
    return rule;
  }

  /** One rule's fields resolved: a field passes every closed list, and is named when fields must be evaluated. */
  private static resolve(rule: ShapeRule): KindShape {
    let fields: null | string[] = null;
    if (rule.closed.length > 0 || rule.unevaluated) {
      const candidates = new Set([...rule.declared, ...rule.closed.flat()]);
      fields = [...candidates].filter(
        (f) =>
          rule.closed.every((names) => names.includes(f)) &&
          (!rule.unevaluated || rule.declared.includes(f)),
      );
    }
    return {
      fields,
      rels: rule.rels,
      required: rule.required,
      values: rule.values,
    };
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
