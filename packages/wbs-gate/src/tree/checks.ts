import Ajv2020 from "ajv/dist/2020";

import type {
  CheckFailure,
  CheckId,
  CheckOptions,
  CheckResult,
  Measure,
  RawDelivery,
  Sources,
  Tree,
  TreeNode,
} from "./types";

import sourcesSchema from "../../../../practices/factory/wbs/sources.schema.json";
import treeSchema from "../../../../practices/factory/wbs/tree.schema.json";
import { Trees } from "./trees";

const PREFIX: Record<TreeNode["type"], string> = {
  epic: "E",
  feature: "F",
  story: "S",
  task: "T",
};

const ALLOWED_PARENT: Record<TreeNode["type"], TreeNode["type"][]> = {
  epic: [],
  feature: ["epic"],
  story: ["feature"],
  task: ["feature", "story"],
};

const VALUE_FIELDS: (keyof Measure)[] = [
  "measure",
  "today",
  "target",
  "read_on",
];
const ADOPTION_FIELDS: (keyof Measure)[] = ["measure", "target", "read_on"];

/** Abbreviations whose full stop does not end a sentence. */
const ABBREVIATIONS = /\b(?:e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|St)\./gi;

/**
 * Part A of the shape rubric: the checks a script can decide.
 *
 * A1 runs first. When either file fails its schema, the other checks do not
 * run, because they would report the same fault many times over.
 */
export class Checks {
  /** Run A1 to A12 on the two files of one delivery. */
  static run(raw: RawDelivery, options: CheckOptions = {}): CheckResult {
    const epicsOnly = options.epicsOnly ?? false;
    const schemaFailures = Checks.a1(raw);
    if (schemaFailures.length > 0) return { failures: schemaFailures };
    const tree = raw.tree as Tree;
    const sources = raw.sources as Sources;
    const failures = [
      ...Checks.a2(tree),
      ...Checks.a3(tree),
      ...Checks.a4(tree),
      ...Checks.a5(tree, epicsOnly),
      ...Checks.a6(tree),
      ...Checks.a7(tree),
      ...Checks.a8(tree, epicsOnly),
      ...Checks.a9(tree),
      ...Checks.a10(tree, sources, epicsOnly),
      ...Checks.a11(tree),
      ...Checks.a12(tree),
    ];
    return { failures, sources, tree };
  }

  /** One line per failure: check id, node id, then the reason. */
  static format(failure: CheckFailure): string {
    return `${failure.check} ${failure.node}: ${failure.message}`;
  }

  /**
   * True when the outcome reads as exactly one sentence. A closing quotation
   * mark or bracket may follow the last full stop, and a common abbreviation
   * such as "Dr." or "e.g." does not end a sentence.
   */
  static isOneSentence(text: string): boolean {
    const t = text
      .trim()
      .replace(ABBREVIATIONS, (m) => m.replaceAll(".", ""))
      .replace(/["'\u201d\u2019)\]]+$/, "");
    if (!/[.!?]$/.test(t)) return false;
    return !/[.!?]["'\u201d\u2019)\]]*\s+["'\u201c\u2018(]?[A-Z0-9]/.test(
      t.slice(0, -1),
    );
  }

  private static a1(raw: RawDelivery): CheckFailure[] {
    const ajv = new Ajv2020({
      allErrors: true,
      strict: true,
      strictRequired: false,
    });
    const out: CheckFailure[] = [];
    for (const [file, schema, data] of [
      ["tree.yaml", treeSchema, raw.tree],
      ["sources.yaml", sourcesSchema, raw.sources],
    ] as const) {
      const validate = ajv.compile(schema);
      if (validate(data)) continue;
      for (const e of validate.errors ?? []) {
        out.push(
          Checks.fail(
            "A1",
            file,
            `${e.instancePath || "/"} ${e.message ?? "is not valid"}`,
          ),
        );
      }
    }
    return out;
  }

  private static a10(
    tree: Tree,
    sources: Sources,
    epicsOnly: boolean,
  ): CheckFailure[] {
    const out: CheckFailure[] = [];
    const known = new Set(sources.sources.map((s) => s.id));
    for (const n of tree.nodes) {
      for (const c of n.covers ?? []) {
        if (!known.has(c))
          out.push(
            Checks.fail("A10", n.id, `covers ${c}, which is not a source item`),
          );
      }
    }
    for (const s of sources.sources) {
      for (const type of epicsOnly
        ? (["epic"] as const)
        : (["epic", "feature"] as const)) {
        const covered = tree.nodes.some(
          (n) => n.type === type && (n.covers ?? []).includes(s.id),
        );
        if (!covered)
          out.push(Checks.fail("A10", s.id, `is covered by no ${type}`));
      }
    }
    if (epicsOnly) return out;
    for (const e of tree.nodes.filter((n) => n.type === "epic")) {
      const features = Trees.childrenOf(tree, e.id).filter(
        (c) => c.type === "feature",
      );
      for (const c of e.covers ?? []) {
        if (!known.has(c)) continue;
        if (!features.some((f) => (f.covers ?? []).includes(c)))
          out.push(
            Checks.fail(
              "A10",
              e.id,
              `covers ${c}, which none of its features covers`,
            ),
          );
      }
    }
    return out;
  }

  private static a11(tree: Tree): CheckFailure[] {
    const out: CheckFailure[] = [];
    const byId = Trees.index(tree);
    for (const n of tree.nodes) {
      const parent = n.parent === null ? undefined : byId.get(n.parent);
      if (!parent) continue;
      const allowed = new Set(parent.covers ?? []);
      for (const c of n.covers ?? []) {
        if (!allowed.has(c))
          out.push(
            Checks.fail(
              "A11",
              n.id,
              `covers ${c}, which its parent ${parent.id} does not cover`,
            ),
          );
      }
    }
    return out;
  }

  private static a12(tree: Tree): CheckFailure[] {
    const out: CheckFailure[] = [];
    const seen = new Map<string, string>();
    for (const n of tree.nodes) {
      const key = `${n.parent ?? ""}\u0000${n.title.trim().toLowerCase()}`;
      const twin = seen.get(key);
      if (twin)
        out.push(
          Checks.fail("A12", n.id, `has the same title as its sibling ${twin}`),
        );
      else seen.set(key, n.id);
      if (n.title.length > 80)
        out.push(
          Checks.fail(
            "A12",
            n.id,
            `title is ${n.title.length} characters; the limit is 80`,
          ),
        );
      if (!Checks.isOneSentence(n.outcome))
        out.push(Checks.fail("A12", n.id, "outcome is not one sentence"));
    }
    return out;
  }

  private static a2(tree: Tree): CheckFailure[] {
    const out: CheckFailure[] = [];
    const seen = new Set<string>();
    for (const n of tree.nodes) {
      if (seen.has(n.id))
        out.push(Checks.fail("A2", n.id, "id is used by more than one node"));
      seen.add(n.id);
      if (!n.id.startsWith(`${PREFIX[n.type]}-`)) {
        out.push(
          Checks.fail(
            "A2",
            n.id,
            `id does not start with ${PREFIX[n.type]}- for a ${n.type}`,
          ),
        );
      }
    }
    return out;
  }

  private static a3(tree: Tree): CheckFailure[] {
    const out: CheckFailure[] = [];
    const byId = Trees.index(tree);
    for (const n of tree.nodes) {
      if (n.type === "epic") {
        if (n.parent !== null)
          out.push(Checks.fail("A3", n.id, "an epic has no parent"));
        continue;
      }
      if (n.parent === null) {
        out.push(Checks.fail("A3", n.id, `a ${n.type} needs a parent`));
        continue;
      }
      const parent = byId.get(n.parent);
      if (!parent) {
        out.push(Checks.fail("A3", n.id, `parent ${n.parent} does not exist`));
        continue;
      }
      if (!ALLOWED_PARENT[n.type].includes(parent.type)) {
        out.push(
          Checks.fail(
            "A3",
            n.id,
            `a ${n.type}'s parent must be ${ALLOWED_PARENT[n.type].join(" or ")}, not ${parent.type} ${parent.id}`,
          ),
        );
      }
    }
    return out;
  }

  private static a4(tree: Tree): CheckFailure[] {
    const out: CheckFailure[] = [];
    const byId = Trees.index(tree);
    for (const n of tree.nodes) {
      const deps = n.depends_on ?? [];
      const ancestors = new Set(Trees.ancestorsOf(tree, n.id));
      const descendants = Trees.descendantsOf(tree, n.id);
      for (const d of deps) {
        if (!byId.has(d))
          out.push(
            Checks.fail("A4", n.id, `depends on ${d}, which does not exist`),
          );
        else if (d === n.id)
          out.push(Checks.fail("A4", n.id, "depends on itself"));
        else if (ancestors.has(d))
          out.push(Checks.fail("A4", n.id, `depends on its ancestor ${d}`));
        else if (descendants.has(d))
          out.push(Checks.fail("A4", n.id, `depends on its descendant ${d}`));
      }
    }
    const nodeEdges = new Map(
      tree.nodes.map((n) => [
        n.id,
        (n.depends_on ?? []).filter((d) => byId.has(d)),
      ]),
    );
    for (const cycle of Checks.cycles(nodeEdges)) {
      out.push(
        Checks.fail(
          "A4",
          cycle[0] as string,
          `dependency cycle: ${cycle.join(" -> ")}`,
        ),
      );
    }
    for (const cycle of Checks.cycles(Checks.featureEdges(tree))) {
      out.push(
        Checks.fail(
          "A4",
          cycle[0] as string,
          `features depend on each other through their children: ${cycle.join(" -> ")}`,
        ),
      );
    }
    return out;
  }

  /**
   * One edge from feature A to feature B when A, or any node under A,
   * depends on B or on any node under B. A cycle here means neither
   * feature can be released first, even when no two nodes form a cycle.
   */
  private static featureEdges(tree: Tree): Map<string, string[]> {
    const byId = Trees.index(tree);
    const featureOf = (id: string): string | undefined => {
      let node = byId.get(id);
      while (node && node.type !== "feature")
        node = node.parent ? byId.get(node.parent) : undefined;
      return node?.id;
    };
    const edges = new Map<string, Set<string>>();
    for (const n of tree.nodes) {
      const from = featureOf(n.id);
      if (!from) continue;
      for (const d of n.depends_on ?? []) {
        const to = byId.has(d) ? featureOf(d) : undefined;
        if (!to || to === from) continue;
        edges.set(from, (edges.get(from) ?? new Set()).add(to));
      }
    }
    return new Map([...edges].map(([k, v]) => [k, [...v].sort()]));
  }

  private static a5(tree: Tree, epicsOnly: boolean): CheckFailure[] {
    return tree.nodes
      .filter((n) => n.type === "feature" || (n.type === "epic" && !epicsOnly))
      .flatMap((n) => {
        const count = Trees.childrenOf(tree, n.id).length;
        if (count >= 2 && count <= 9) return [];
        return [
          Checks.fail(
            "A5",
            n.id,
            `has ${count} ${count === 1 ? "child" : "children"}; a ${n.type} needs 2 to 9`,
          ),
        ];
      });
  }

  private static a6(tree: Tree): CheckFailure[] {
    const out: CheckFailure[] = [];
    for (const n of tree.nodes.filter((x) => x.type === "epic")) {
      for (const [name, measure, fields] of [
        ["value_measure", n.value_measure, VALUE_FIELDS],
        ["adoption_measure", n.adoption_measure, ADOPTION_FIELDS],
      ] as const) {
        const empty = fields.filter((f) => !(measure?.[f] ?? "").trim());
        if (empty.length > 0)
          out.push(
            Checks.fail("A6", n.id, `${name} has no ${empty.join(", ")}`),
          );
      }
    }
    return out;
  }

  private static a7(tree: Tree): CheckFailure[] {
    return tree.nodes
      .filter((n) => n.type === "epic" || n.type === "feature")
      .filter((n) => !(n.non_goals ?? []).some((g) => g.trim()))
      .map((n) => Checks.fail("A7", n.id, "has no non-goal"));
  }

  private static a8(tree: Tree, epicsOnly: boolean): CheckFailure[] {
    const out: CheckFailure[] = [];
    for (const n of tree.nodes.filter((x) => Trees.isLeaf(tree, x.id))) {
      if (epicsOnly && n.type === "epic") continue;
      if (n.type !== "story" && n.type !== "task") {
        out.push(Checks.fail("A8", n.id, `a ${n.type} cannot be a leaf`));
        continue;
      }
      if (!n.size) out.push(Checks.fail("A8", n.id, "leaf has no size"));
    }
    return out;
  }

  private static a9(tree: Tree): CheckFailure[] {
    return tree.nodes
      .filter((n) => n.size === "L" && Trees.isLeaf(tree, n.id))
      .map((n) => Checks.fail("A9", n.id, "leaf has size L; split it"));
  }

  private static cycles(edges: Map<string, string[]>): string[][] {
    const state = new Map<string, "done" | "open">();
    const stack: string[] = [];
    const found: string[][] = [];
    const visit = (id: string): void => {
      state.set(id, "open");
      stack.push(id);
      for (const d of edges.get(id) ?? []) {
        if (state.get(d) === "open")
          found.push([...stack.slice(stack.indexOf(d)), d]);
        else if (!state.has(d)) visit(d);
      }
      stack.pop();
      state.set(id, "done");
    };
    for (const id of edges.keys()) if (!state.has(id)) visit(id);
    return found;
  }

  private static fail(
    check: CheckId,
    node: string,
    message: string,
  ): CheckFailure {
    return { check, message, node };
  }
}
