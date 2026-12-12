/**
 * Bundle `src/cli.ts` for Node, twice: to `dist/cli.js` for npm, and to the
 * catalog plugin's `scripts/repo-catalog.mjs`.
 *
 * A plugin is installed by copying its folder, and nothing is built on the
 * machine that installs it, so the plugin's bundle is committed. `--check`
 * builds in memory and fails when the committed file differs, so a change to
 * the source cannot land without its bundle.
 *
 *   bun build.ts           write both bundles
 *   bun build.ts --check   exit 1 when the plugin's bundle is out of date
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const root = import.meta.dir;
const pluginBundle = join(
  root,
  "..",
  "..",
  "plugins",
  "catalog",
  "scripts",
  "repo-catalog.mjs",
);

const result = await Bun.build({
  entrypoints: [join(root, "src", "cli.ts")],
  format: "esm",
  minify: true,
  packages: "bundle",
  root,
  target: "node",
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
const output = result.outputs[0];
if (!output) {
  console.error("The build gave no output");
  process.exit(1);
}
const bundle = await output.text();

if (process.argv.includes("--check")) {
  const current = existsSync(pluginBundle)
    ? readFileSync(pluginBundle, "utf8")
    : "";
  if (current !== bundle) {
    console.error(
      "plugins/catalog/scripts/repo-catalog.mjs is out of date. Run `bun run build` in packages/repo-catalog and commit the result.",
    );
    process.exit(1);
  }
  console.log("plugins/catalog/scripts/repo-catalog.mjs is up to date");
} else {
  for (const target of [join(root, "dist", "cli.js"), pluginBundle]) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, bundle);
    chmodSync(target, 0o755);
    console.log(`built ${target}`);
  }
}
