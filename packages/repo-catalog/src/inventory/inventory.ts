import { parse } from "yaml";

import type { IRepo } from "./interfaces";
import type {
  ComponentType,
  Evidence,
  FoundApi,
  FoundComponent,
  FoundResource,
  FoundSystem,
  Inventory,
} from "./types";

interface PackageJson {
  bin?: unknown;
  dependencies?: Record<string, string>;
  description?: string;
  devDependencies?: Record<string, string>;
  name?: string;
  workspaces?: string[] | { packages?: string[] };
}

/** Resource types worth a catalog entry: stores, queues, compute and the like. */
const KEPT_RESOURCE =
  /(sql|postgres|mysql|cosmos|database|storage|bucket|blob|queue|topic|servicebus|eventhub|eventgrid|redis|cache|vault|registry|cluster|containerapp|webapp|functionapp|function|staticsite|appservice|serverfarm|cdn|frontdoor|dnszone|dynamodb|sns|sqs|lambda|ecs|eks|aks|s3|loganalytics|insights|search|apimanagement)/i;
/** Resource types that only wire other resources together. */
const DROPPED_RESOURCE =
  /(role|assignment|policy|permission|rule|iam|diagnostic|lock|identity|attachment|association|config|setting|version|secret|key|certificate|logger|namedvalue|operation|product|subscription|backend|schema|tag)/i;
const WEBSITE_DEPENDENCIES = [
  "astro",
  "next",
  "nuxt",
  "@sveltejs/kit",
  "vite",
  "gatsby",
  "@remix-run/react",
];
const IAC_DEPENDENCIES = [/^@pulumi\//, /^aws-cdk-lib$/, /^cdktf$/];

/** Reads a repository and lists what its code shows. */
export class Inventories {
  /** The folder of a path, "" at the root. */
  static dirOf(path: string): string {
    const i = path.lastIndexOf("/");
    return i < 0 ? "" : path.slice(0, i);
  }

  /**
   * Expands workspace patterns ("packages/*", "services/idam", "apps/**") against
   * the folders that hold a package.json. A pattern that starts with "!" removes
   * the folders it matches.
   */
  static matchWorkspaces(patterns: string[], packageDirs: string[]): string[] {
    const toRegex = (p: string) =>
      new RegExp(
        `^${p
          .replace(/^\.\//, "")
          .replace(/\/$/, "")
          .split("/")
          .map((s) =>
            s === "**"
              ? ".*"
              : s
                  // Runs of "*" become one, so a pattern cannot stack quantifiers.
                  .replace(/\*+/g, "*")
                  .replace(/[.+^${}()|[\]\\]/g, "\\$&")
                  .replace(/\*/g, "[^/]*"),
          )
          .join("/")}$`,
      );
    const include = patterns.filter((p) => !p.startsWith("!")).map(toRegex);
    const exclude = patterns
      .filter((p) => p.startsWith("!"))
      .map((p) => toRegex(p.slice(1)));
    return packageDirs.filter(
      (d) =>
        d !== "" &&
        include.some((r) => r.test(d)) &&
        !exclude.some((r) => r.test(d)),
    );
  }

  /** The folder of the deepest component that holds a path. */
  static ownerOf(path: string, dirs: string[]): string | undefined {
    let best: string | undefined;
    for (const d of dirs) {
      const inside = d === "" || path === d || path.startsWith(`${d}/`);
      if (inside && (best === undefined || d.length > best.length)) best = d;
    }
    return best;
  }

  /** True when the start of a YAML or JSON file names an OpenAPI or Swagger version, however it is laid out. */
  static looksLikeOpenApi(text: string): boolean {
    const head = text.slice(0, 2000);
    return (
      /^\s*["']?(openapi|swagger)["']?\s*:/m.test(head) ||
      /"(openapi|swagger)"\s*:/.test(head)
    );
  }

  /** An OpenAPI document's info block, or undefined when the text does not parse. */
  static parseOpenApi(
    text: string,
  ): undefined | { info?: { description?: string; title?: string } } {
    try {
      return (parse(text) ?? {}) as {
        info?: { description?: string; title?: string };
      };
    } catch {
      return undefined;
    }
  }

  /** The resources declared in one infrastructure file. */
  static resourcesIn(file: string, text: string): FoundResource[] {
    const out: FoundResource[] = [];
    const add = (tool: FoundResource["tool"], type: string, name: string) => {
      if (
        !KEPT_RESOURCE.test(type) ||
        DROPPED_RESOURCE.test(type.split(/[./:_]/).pop() ?? type)
      )
        return;
      out.push({ file, name, tool, type });
    };
    if (file.endsWith(".tf")) {
      for (const m of text.matchAll(/^\s*resource\s+"([\w-]+)"\s+"([\w-]+)"/gm))
        add("terraform", m[1] ?? "", m[2] ?? "");
    } else if (file.endsWith(".bicep")) {
      for (const m of text.matchAll(/^\s*resource\s+(\w+)\s+'([^@']+)@/gm))
        add("bicep", m[2] ?? "", m[1] ?? "");
    } else if (/\.(ts|js|mts|mjs)$/.test(file)) {
      for (const m of text.matchAll(
        /new\s+([A-Za-z_$][\w$]*(?:\.[\w$]+)+|[A-Z][\w$]*)\(\s*this\s*,\s*(["'`])([^"'`$]+)\2/g,
      ))
        add("cdk", m[1] ?? "", m[3] ?? "");
      for (const m of text.matchAll(
        /new\s+([A-Za-z_$][\w$]*(?:\.[\w$]+)+|[A-Z][\w$]*)\(\s*(["'`])([^"'`$]+)\2/g,
      ))
        add("pulumi", m[1] ?? "", m[3] ?? "");
    }
    return out;
  }

  /** Everything the repository's code shows. */
  static scan(repo: IRepo): Inventory {
    const files = repo.files().filter((f) => !/(^|\/)node_modules\//.test(f));
    const tracked = new Set(files);
    // Only files git tracks count, so an untracked package.json changes nothing.
    const read = (path: string) => (tracked.has(path) ? repo.read(path) : null);
    const json = (path: string): PackageJson | null => {
      const text = read(path);
      if (text === null) return null;
      try {
        return JSON.parse(text) as PackageJson;
      } catch {
        return null;
      }
    };

    const root = json("package.json");
    const patterns = Inventories.workspacePatterns(
      root,
      read("pnpm-workspace.yaml"),
    );
    const packageDirs = files
      .filter((f) => f === "package.json" || f.endsWith("/package.json"))
      .map(Inventories.dirOf);
    const workspaceDirs = Inventories.matchWorkspaces(patterns, packageDirs);
    const componentDirs = new Set<string>(
      workspaceDirs.length > 0 ? workspaceDirs : root ? [""] : [],
    );

    const dockerfiles = files.filter((f) =>
      /^(Dockerfile|Containerfile)([.-].*)?$/.test(f.split("/").pop() ?? ""),
    );
    // An infrastructure project is a component of its own, even inside the
    // root package; a Dockerfile only adds one outside every package.
    const iacProjects = new Set(
      files
        .filter(
          (f) =>
            /(^|\/)(Pulumi\.ya?ml|cdk\.json)$/.test(f) ||
            f.endsWith(".tf") ||
            f.endsWith(".bicep"),
        )
        .map(Inventories.dirOf),
    );
    for (const d of iacProjects) {
      const owner = Inventories.ownerOf(d, [...componentDirs]);
      if (owner === undefined || (owner === "" && d !== ""))
        componentDirs.add(d);
    }
    for (const d of dockerfiles.map(Inventories.dirOf)) {
      if (Inventories.ownerOf(d, [...componentDirs]) === undefined)
        componentDirs.add(d);
    }

    const workflows = files.filter((f) =>
      /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f),
    );
    const workflowText = new Map(workflows.map((w) => [w, repo.read(w) ?? ""]));
    const dirs = [...componentDirs].sort();

    const components: FoundComponent[] = dirs.map((dir) => {
      const pkgPath = dir === "" ? "package.json" : `${dir}/package.json`;
      const pkg = json(pkgPath);
      const inside = (f: string) => dir === "" || f.startsWith(`${dir}/`);
      const own = (f: string) =>
        inside(f) && Inventories.ownerOf(f, dirs) === dir;
      const evidence: Evidence[] = [];
      if (pkg) evidence.push({ path: pkgPath, reason: "package" });
      const docker = dockerfiles.filter(own);
      for (const d of docker)
        evidence.push({ path: d, reason: "container image" });
      for (const f of files)
        if (own(f) && /(^|\/)(Pulumi\.ya?ml|cdk\.json)$|\.(tf|bicep)$/.test(f))
          evidence.push({ path: f, reason: "infrastructure code" });
      const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
      const iac =
        Object.keys(deps).some((n) =>
          IAC_DEPENDENCIES.some((r) => r.test(n)),
        ) || files.some((f) => own(f) && iacProjects.has(Inventories.dirOf(f)));
      if (dir !== "") {
        for (const [w, text] of workflowText)
          if (text.includes(dir))
            evidence.push({ path: w, reason: "workflow names the folder" });
      }
      const pulumiFile = [
        `${dir === "" ? "" : `${dir}/`}Pulumi.yaml`,
        `${dir === "" ? "" : `${dir}/`}Pulumi.yml`,
      ].find((f) => files.includes(f));
      const pulumiName = pulumiFile
        ? repo.read(pulumiFile)?.match(/^name:\s*["']?([\w.-]+)/m)?.[1]
        : undefined;
      const name =
        pulumiName ??
        Inventories.stripScope(pkg?.name) ??
        (dir === "" ? repo.name() : (dir.split("/").pop() ?? dir));
      return {
        description: pkg?.description,
        dir,
        evidence,
        name,
        type: Inventories.typeOf(dir, pkg, deps, docker.length > 0, iac),
      };
    });

    const apis: FoundApi[] = [];
    for (const f of files) {
      if (
        !/\.(ya?ml|json)$/.test(f) ||
        /(^|\/)(package|tsconfig|package-lock|composer)\.json$/.test(f)
      )
        continue;
      const text = repo.read(f);
      if (text === null || !Inventories.looksLikeOpenApi(text)) continue;
      const doc = Inventories.parseOpenApi(text);
      if (doc === undefined) continue;
      const dir = Inventories.dirOf(f);
      apis.push({
        component: Inventories.ownerOf(f, dirs),
        description: doc?.info?.description?.split("\n")[0],
        file: f,
        title: doc?.info?.title ?? (dir.split("/").pop() || repo.name()),
      });
    }

    const iacDirs = components
      .filter((c) => c.type === "infrastructure")
      .map((c) => c.dir);
    const resources: FoundResource[] = [];
    for (const f of files) {
      const owner = Inventories.ownerOf(f, dirs);
      const inIac = owner !== undefined && iacDirs.includes(owner);
      if (!(
        f.endsWith(".tf") ||
        f.endsWith(".bicep") ||
        (inIac && /\.(ts|js|mts|mjs)$/.test(f) && !/\.(test|spec)\./.test(f))
      ))
        continue;
      const text = repo.read(f);
      if (text === null) continue;
      for (const r of Inventories.resourcesIn(f, text))
        resources.push({ ...r, component: owner });
    }

    return {
      apis,
      components,
      resources,
      system: Inventories.system(repo, root, files),
    };
  }

  /** "@scope/name" → "name". */
  static stripScope(name: string | undefined): string | undefined {
    return name?.replace(/^@[^/]+\//, "");
  }

  /** The repository as a whole: its name, title, description and owner. */
  static system(
    repo: IRepo,
    root: PackageJson | null,
    files: string[],
  ): FoundSystem {
    const name = repo.name();
    const readme = files.find((f) => /^readme\.md$/i.test(f));
    const heading = readme
      ? repo
          .read(readme)
          ?.match(/^#\s+(.+)$/m)?.[1]
          ?.trim()
      : undefined;
    const codeowners = [
      "CODEOWNERS",
      ".github/CODEOWNERS",
      "docs/CODEOWNERS",
    ].find((f) => files.includes(f));
    let owner: string | undefined;
    if (codeowners) {
      const line = (repo.read(codeowners) ?? "")
        .split("\n")
        .map((l) => l.trim())
        .find((l) => /^\*\s+\S/.test(l));
      owner = line?.split(/\s+/)[1];
    }
    return {
      description: root?.description,
      name,
      owner,
      title: heading?.replace(/[`*_]/g, "") ?? name,
    };
  }

  /** What kind of component a folder holds. */
  static typeOf(
    dir: string,
    pkg: PackageJson | null,
    deps: Record<string, string>,
    docker: boolean,
    iac: boolean,
  ): ComponentType {
    if (iac) return "infrastructure";
    if (docker) return "service";
    if (WEBSITE_DEPENDENCIES.some((d) => d in deps)) return "website";
    if (pkg?.bin) return "tool";
    if (
      /(^|\/)(tests?|acceptance|e2e)(\/|$)/.test(dir) ||
      /-(tests?|e2e)$/.test(pkg?.name ?? "")
    )
      return "tests";
    return "library";
  }

  /** The workspace patterns from package.json, or from pnpm-workspace.yaml. */
  static workspacePatterns(
    root: PackageJson | null,
    pnpm: null | string,
  ): string[] {
    const ws = root?.workspaces;
    const fromRoot = Array.isArray(ws) ? ws : (ws?.packages ?? []);
    if (fromRoot.length > 0 || pnpm === null) return fromRoot;
    try {
      const doc = parse(pnpm) as { packages?: string[] } | null;
      return doc?.packages ?? [];
    } catch {
      return [];
    }
  }
}
