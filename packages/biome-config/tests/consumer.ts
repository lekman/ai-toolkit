import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

interface Diagnostic {
  category?: string;
  location?: { path?: string; start?: { line?: number } };
  message?: string;
}

export const packageDir = join(import.meta.dir, "..");
export const fixtures = join(import.meta.dir, "fixtures");
const biome = join(packageDir, "node_modules", ".bin", "biome");

/** The marker every plugin message ends with: its config, rule and link. */
export const pluginMarker =
  /\((silent-failures|architecture)\/([a-z-]+): https:\/\/\S+#([a-z-]+)\)/;

/**
 * A consumer project in a temporary folder: the package's published files in
 * node_modules, a biome.json that extends one config, and the fixture folders.
 * This is the layout `npm install` gives a consumer. Each fixture folder is
 * copied to the same path in the project, so the paths the configs scope by
 * stay the same. The `recommended` preset keeps Biome's own recommended
 * rules on, as a consumer's project does.
 */
export function consumerProject(
  config: string,
  folders: string[],
  preset: "none" | "recommended" = "none",
): string {
  const root = mkdtempSync(join(tmpdir(), "biome-config-"));
  const installed = join(root, "node_modules", "@lekman", "biome-config");
  const manifest = JSON.parse(
    readFileSync(join(packageDir, "package.json"), "utf8"),
  ) as { files: string[] };
  for (const entry of [...manifest.files, "package.json"]) {
    cpSync(join(packageDir, entry), join(installed, entry), {
      recursive: true,
    });
  }
  writeFileSync(
    join(root, "biome.json"),
    JSON.stringify({
      assist: { enabled: false },
      extends: [`@lekman/biome-config/configs/${config}`],
      formatter: { enabled: false },
      linter: { enabled: true, rules: { preset } },
      root: true,
    }),
  );
  for (const folder of folders) {
    cpSync(join(fixtures, folder), join(root, folder), { recursive: true });
  }
  return root;
}

/** Runs Biome in the project over one file or folder, and returns its diagnostics. */
export function lint(root: string, path: string): Diagnostic[] {
  const run = Bun.spawnSync(
    [biome, "lint", "--reporter=json", "--max-diagnostics=none", path],
    { cwd: root },
  );
  const report = run.stdout.toString();
  const start = report.indexOf("{");
  if (start < 0) {
    throw new Error(`Biome printed no report: ${run.stderr.toString()}`);
  }
  const parsed = JSON.parse(report.slice(start)) as {
    diagnostics?: Diagnostic[];
  };
  return parsed.diagnostics ?? [];
}

/** Each diagnostic as `path line rule`, sorted. */
export function found(diagnostics: Diagnostic[]): string[] {
  return diagnostics
    .map((d) => {
      const rule =
        d.category === "plugin"
          ? `plugin/${pluginMarker.exec(d.message ?? "")?.[2]}`
          : d.category;
      return `${d.location?.path} ${d.location?.start?.line} ${rule}`;
    })
    .sort();
}

/**
 * The fixture file, or every file below the fixture folder, as paths relative
 * to the fixtures.
 */
function filesIn(path: string): string[] {
  if (statSync(join(fixtures, path)).isFile()) return [path];
  return readdirSync(join(fixtures, path), {
    recursive: true,
    withFileTypes: true,
  })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(fixtures, join(entry.parentPath, entry.name)));
}

/**
 * The rules each `expect:` comment in a fixture file or folder names, as
 * `path line rule`, sorted. A comment can name more than one rule, separated
 * by commas. `expect-next-line:` names the rules for the line below the
 * comment.
 */
export function expected(path: string): string[] {
  return filesIn(path)
    .flatMap((file) =>
      readFileSync(join(fixtures, file), "utf8")
        .split("\n")
        .flatMap((line, index) => {
          const marker =
            /\/\/ expect(-next-line)?: ([^\s,]+(?:, [^\s,]+)*)/.exec(line);
          if (!marker?.[2]) return [];
          const at = marker[1] ? index + 2 : index + 1;
          return marker[2].split(", ").map((rule) => `${file} ${at} ${rule}`);
        }),
    )
    .sort();
}
