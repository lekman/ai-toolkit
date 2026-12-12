import type { Inventory } from "../inventory";
import type { Entity, Link } from "./types";

/** Names that many repositories use for a package, so they say nothing on their own. */
const GENERIC_NAMES = new Set([
  "api",
  "app",
  "client",
  "common",
  "core",
  "docs",
  "infra",
  "infrastructure",
  "lib",
  "server",
  "service",
  "shared",
  "tests",
  "ui",
  "utils",
  "web",
  "website",
]);

/** Turns what the code shows into catalog entities. */
export class Entities {
  /** The entities the code shows, every one marked "generated". */
  static fromInventory(inv: Inventory): Entity[] {
    const used = new Set<string>();
    const ref = (kind: string, name: string) => {
      const base = `${kind}:${Entities.slug(name) || kind}`;
      let r = base;
      for (let n = 2; used.has(r); n++) r = `${base}-${n}`;
      used.add(r);
      return r;
    };
    const system = ref("system", inv.system.name);
    const owner = inv.system.owner;

    const apiRefs = inv.apis.map((a) => ({ api: a, ref: ref("api", a.title) }));
    const resourceRefs = inv.resources.map((r) => ({
      ref: ref("resource", r.name),
      resource: r,
    }));

    const out: Entity[] = [
      Entities.clean({
        description: inv.system.description,
        kind: "system",
        owner,
        ref: system,
        source: "generated",
        title: inv.system.title,
      }),
    ];
    for (const c of inv.components) {
      const links: Link[] = [
        ...apiRefs
          .filter((a) => a.api.component === c.dir)
          .map((a) => ({ rel: "providesApi", to: a.ref })),
        ...resourceRefs
          .filter((r) => r.resource.component === c.dir)
          .map((r) => ({ rel: "provisions", to: r.ref })),
      ];
      out.push(
        Entities.clean({
          description: c.description,
          kind: "component",
          links: links.length > 0 ? links : undefined,
          owner,
          path: c.dir === "" ? "." : c.dir,
          ref: ref(
            "component",
            Entities.componentName(c.name, inv.system.name),
          ),
          source: "generated",
          system,
          title: Entities.title(c.name),
          type: c.type,
        }),
      );
    }
    for (const { api, ref: r } of apiRefs)
      out.push(
        Entities.clean({
          description: api.description,
          kind: "api",
          ref: r,
          source: "generated",
          title: api.title,
          type: "openapi",
        }),
      );
    for (const { ref: r, resource } of resourceRefs)
      out.push(
        Entities.clean({
          kind: "resource",
          ref: r,
          source: "generated",
          title: resource.name,
          type: resource.type,
        }),
      );
    return out;
  }

  /** A component's name for its ref: a generic name such as "core" gets the system's name in front, so refs stay unique across repositories. */
  static componentName(name: string, system: string): string {
    const slug = Entities.slug(name);
    return GENERIC_NAMES.has(slug) ? `${Entities.slug(system)}-${slug}` : slug;
  }

  /** "@Scope/Hosted_API v2" → "hosted-api-v2". */
  static slug(text: string): string {
    return text
      .replace(/^@[^/]+\//, "")
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  /** "hosted-api" → "Hosted API". Short words that read as acronyms stay upper case. */
  static title(name: string): string {
    const acronyms = new Set([
      "api",
      "cli",
      "ui",
      "db",
      "iac",
      "sdk",
      "mcp",
      "ci",
      "cd",
      "e2e",
    ]);
    return Entities.slug(name)
      .split("-")
      .filter(Boolean)
      .map((w) =>
        acronyms.has(w) ? w.toUpperCase() : w[0]?.toUpperCase() + w.slice(1),
      )
      .join(" ");
  }

  /** Drops fields with no value, so the file holds only what is known. */
  private static clean(e: Entity): Entity {
    return Object.fromEntries(
      Object.entries(e).filter(([, v]) => v !== undefined && v !== ""),
    ) as Entity;
  }
}
