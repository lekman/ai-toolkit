/**
 * Bundle `src/offload.ts` to `scripts/offload.mjs` with Bun, for Node.
 *
 * A plugin is installed by copying its folder, and nothing is built on the
 * machine that installs it. The bundle is therefore committed. `--check`
 * builds in memory and fails when the committed file differs, so a change to
 * the source cannot land without its bundle.
 *
 *   bun build.ts           write scripts/offload.mjs
 *   bun build.ts --check   exit 1 when scripts/offload.mjs is out of date
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = import.meta.dir;
const target = join(root, "scripts", "offload.mjs");

const result = await Bun.build({
  entrypoints: [join(root, "src", "offload.ts")],
  root,
  target: "node",
  format: "esm",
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
  const current = existsSync(target) ? readFileSync(target, "utf8") : "";
  if (current !== bundle) {
    console.error(
      "scripts/offload.mjs is out of date. Run `bun run build` in plugins/plugins-offload and commit the result.",
    );
    process.exit(1);
  }
  console.log("scripts/offload.mjs is up to date");
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bundle, { mode: 0o755 });
  console.log("built scripts/offload.mjs");
}
