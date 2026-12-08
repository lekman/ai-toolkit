#!/usr/bin/env bun
// PreToolUse(Edit|Write|MultiEdit) guard: an agent may not change an existing
// lint, format, type or commit-check configuration to make a check pass. It
// fixes the code instead. Creating a config that does not exist yet is allowed.
// The idea and the base file list come from the config-protection hook in ECC
// (github.com/affaan-m/ECC, MIT).
import { existsSync, lstatSync, readFileSync } from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";

/** Where the plugin documents the rule. A link, because the hook runs in other repositories. */
export const DOCS =
  "https://github.com/lekman/ai-toolkit/blob/main/plugins/git/README.md#the-config-guard";

/** The exemption list, relative to the repository root. Only a person writes it. */
export const EXEMPTIONS = ".claude/config-guard-exemptions";

/** Config files matched by their name alone, lower case. */
const NAMES = new Set([
  ".biome.json",
  ".biome.jsonc",
  ".coderabbit.yaml",
  ".coderabbit.yml",
  ".eslintignore",
  ".markdownlintignore",
  ".pre-commit-config.yaml",
  ".pre-commit-config.yml",
  ".prettierignore",
  ".ruff.toml",
  ".shellcheckrc",
  ".stylelintignore",
  "biome.json",
  "biome.jsonc",
  "ruff.toml",
]);

/** Config files matched by a name pattern. */
const PATTERNS = [
  // eslint.config.mjs, eslint.config.base.mjs, commitlint.config.ts ...
  /^(eslint|prettier|stylelint|commitlint|oxlint)\.config(\.[\w-]+)*\.(js|mjs|cjs|ts|mts|cts|json)$/,
  // .eslintrc, .prettierrc.json, .commitlintrc.yml, .oxlintrc.json ...
  /^\.(eslintrc|prettierrc|stylelintrc|markdownlintrc|commitlintrc|oxlintrc)(\.[\w-]+)*$/,
  // .markdownlint.yaml, .markdownlint-cli2.jsonc ...
  /^\.markdownlint(-cli2)?\.(json|jsonc|yaml|yml|cjs|mjs)$/,
  // lefthook.yml, .lefthook.yml, lefthook-local.yml ...
  /^\.?lefthook(-local)?\.(yml|yaml|json|toml)$/,
  // GritQL rules, such as Biome plugins.
  /\.grit$/,
];

/** Config files matched by the folder they sit in. Paths use forward slashes, lower case. */
const FOLDERS = [
  /\/\.husky\//,
  /\/\.trunk\/(trunk|user)\.yaml$/,
  /\/\.trunk\/configs\//,
  /\/\.grit\//,
];

/** tsconfig.json, tsconfig.build.json, jsconfig.json ... */
const TSCONFIG = /^(ts|js)config([.-][\w.-]+)?\.json$/;

/** Compiler options that decide how strict the type check is, or whether it runs. */
const STRICTNESS =
  /^(strict|noImplicit|noUnused|noUnchecked|noFallthrough|noPropertyAccess|exactOptional|useUnknown|alwaysStrict|allowUnreachable|allowUnused|skip\w*LibCheck|checkJs|noCheck$)/;

/** What kind of file a path is, as far as this guard is concerned. */
export type Kind = "config" | "exemptions" | "tsconfig";

/** Classifies a path, or returns null when the guard does not care about it. */
export function kindOf(path: string): Kind | null {
  const posix = path.replaceAll("\\", "/").toLowerCase();
  const name = basename(posix);
  if (posix.endsWith(`/${EXEMPTIONS}`) || posix === EXEMPTIONS)
    return "exemptions";
  if (TSCONFIG.test(name)) return "tsconfig";
  if (NAMES.has(name)) return "config";
  if (PATTERNS.some((p) => p.test(name))) return "config";
  if (FOLDERS.some((p) => p.test(posix))) return "config";
  return null;
}

type Input = {
  content?: string;
  edits?: Array<{
    file_path?: string;
    new_string?: string;
    old_string?: string;
    replace_all?: boolean;
  }>;
  file_path?: string;
  new_string?: string;
  old_string?: string;
  replace_all?: boolean;
};

/** The hook payload fields this guard reads. */
export type Payload = { cwd?: string; tool_input?: Input; tool_name?: string };

type Edit = { all: boolean; next: string; prev: string };
type Target = { content?: string; edits: Edit[]; path: string };

/** Every file the tool call writes, with the change it makes to each. */
export function targets(payload: Payload): Target[] {
  const input = payload.tool_input ?? {};
  const cwd = payload.cwd ?? process.cwd();
  const abs = (p: string) => (isAbsolute(p) ? p : resolve(cwd, p));
  const shared = input.file_path ?? "";
  if (payload.tool_name === "Write")
    return shared
      ? [{ content: input.content ?? "", edits: [], path: abs(shared) }]
      : [];
  if (payload.tool_name === "Edit")
    return shared
      ? [
          {
            edits: [
              {
                all: input.replace_all === true,
                next: input.new_string ?? "",
                prev: input.old_string ?? "",
              },
            ],
            path: abs(shared),
          },
        ]
      : [];
  if (payload.tool_name === "MultiEdit") {
    // An entry may name its own file; one that does not uses the shared path.
    const byPath = new Map<string, Edit[]>();
    for (const e of input.edits ?? []) {
      const path = e.file_path || shared;
      if (!path) continue;
      const list = byPath.get(abs(path)) ?? [];
      list.push({
        all: e.replace_all === true,
        next: e.new_string ?? "",
        prev: e.old_string ?? "",
      });
      byPath.set(abs(path), list);
    }
    return [...byPath].map(([path, edits]) => ({ edits, path }));
  }
  return [];
}

/** True when something exists at the path. Any error other than "not found" counts as present. */
function present(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (err) {
    return (err as { code?: string }).code !== "ENOENT";
  }
}

/** A file's text, or null when it cannot be read. */
function readText(path: string): null | string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** The repository root above a file: the nearest folder holding `.git`. */
export function rootOf(path: string, fallback: string): string {
  let dir = dirname(path);
  for (;;) {
    if (existsSync(join(dir, ".git"))) return dir;
    const up = dirname(dir);
    if (up === dir) return fallback;
    dir = up;
  }
}

/**
 * True when the root's exemption list names the path. Each line is a path or
 * glob relative to the root, then a reason. A line with no reason does not count.
 */
export function exempt(root: string, rel: string): boolean {
  const text = readText(join(root, EXEMPTIONS));
  if (text === null) return false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [pattern, ...reason] = line.split(/\s+/);
    if (!pattern || reason.join(" ").trim() === "") continue;
    if (new Bun.Glob(pattern.replace(/^\.\//, "")).match(rel)) return true;
  }
  return false;
}

/** The file's text after the edits, or null when an edit would not apply. */
function after(before: string, target: Target): null | string {
  if (target.content !== undefined) return target.content;
  let text = before;
  for (const e of target.edits) {
    if (!e.prev || !text.includes(e.prev)) return null;
    text = e.all
      ? text.replaceAll(e.prev, e.next)
      : text.replace(e.prev, () => e.next);
  }
  return text;
}

/** Parses JSON with comments and trailing commas, as tsconfig allows. */
export function parseJsonc(text: string): unknown {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const start = i;
      for (i++; i < text.length && text[i] !== '"'; i++)
        if (text[i] === "\\") i++;
      out += text.slice(start, i + 1);
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i < 0) break;
      i++;
    } else if (c === "}" || c === "]") {
      // A comma before a closing bracket, outside any string, is a trailing comma.
      out = out.replace(/,(\s*)$/, "$1") + c;
    } else out += c;
  }
  return JSON.parse(out);
}

type TsConfig = {
  compilerOptions?: Record<string, unknown>;
  exclude?: unknown;
  extends?: unknown;
};

/**
 * The type-checking settings an edit to a tsconfig changes: the strictness
 * options, `exclude` and `extends`. Other edits, such as `include` or `paths`,
 * are ordinary work and return an empty list.
 */
export function strictnessChanges(before: string, next: string): string[] {
  let a: TsConfig;
  let b: TsConfig;
  try {
    a = (parseJsonc(before) ?? {}) as TsConfig;
    b = (parseJsonc(next) ?? {}) as TsConfig;
  } catch {
    return ["(the file could not be read as JSON)"];
  }
  const same = (x: unknown, y: unknown) =>
    JSON.stringify(x) === JSON.stringify(y);
  const changed: string[] = [];
  for (const key of ["extends", "exclude"] as const)
    if (!same(a[key], b[key])) changed.push(key);
  const optsA = a.compilerOptions ?? {};
  const optsB = b.compilerOptions ?? {};
  const keys = new Set([...Object.keys(optsA), ...Object.keys(optsB)]);
  for (const key of [...keys].sort())
    if (STRICTNESS.test(key) && !same(optsA[key], optsB[key]))
      changed.push(`compilerOptions.${key}`);
  return changed;
}

/** The text shown when a change is refused: where, what to do instead, the rule, the docs. */
export function blockMessage(
  rel: string,
  kind: Kind,
  changed: string[] = [],
): string {
  const how = [
    "If the check itself is wrong, stop and tell the person what to change and why.",
    `A person lets you edit the file by adding a line to ${EXEMPTIONS}:`,
    `  ${rel}  <reason>`,
  ];
  const what =
    kind === "exemptions"
      ? [
          `${rel}: this is the config guard's exemption list. Only a person writes it.`,
          "Ask the person to add the exemption, with the path and the reason.",
        ]
      : kind === "tsconfig"
        ? [
            `${rel}: this edit changes ${changed.join(", ")}, which decide what the type check reports.`,
            "Fix the type errors in the code instead. Other edits to this file, such as `include` or `paths`, are allowed.",
            ...how,
          ]
        : [
            `${rel}: this file configures a check, and an agent may not change an existing one.`,
            "Fix the code the check reports instead.",
            ...how,
          ];
  return [...what, "Rule: config-guard", `Docs: ${DOCS}`].join("\n");
}

/** Returns the refusal for the first protected change in the tool call, else null. */
export function check(payload: Payload): null | string {
  const cwd = payload.cwd ?? process.cwd();
  for (const target of targets(payload)) {
    const kind = kindOf(target.path);
    if (!kind) continue;
    const root = rootOf(target.path, cwd);
    const rel = relative(root, target.path).replaceAll("\\", "/");
    if (kind === "exemptions") return blockMessage(rel, kind);
    if (!present(target.path)) continue; // a new config has nothing to weaken
    if (exempt(root, rel)) continue;
    if (kind === "config") return blockMessage(rel, kind);
    const before = readText(target.path);
    if (before === null)
      return blockMessage(rel, kind, ["(the file could not be read)"]);
    const next = after(before, target);
    if (next === null) continue; // the edit does not apply, so the tool fails anyway
    const changed = strictnessChanges(before, next);
    if (changed.length > 0) return blockMessage(rel, kind, changed);
  }
  return null;
}

if (import.meta.main) {
  let payload: Payload;
  try {
    payload = JSON.parse(await Bun.stdin.text());
  } catch {
    process.exit(0); // not a payload this guard can read; let the call through
  }
  const message = check(payload);
  if (message) {
    // The structured deny and exit code 2 each block a PreToolUse call on
    // their own, so emit both.
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: message,
        },
      }),
    );
    console.error(message);
    process.exit(2);
  }
  process.exit(0);
}
