/**
 * Bundle `src/cli.ts` for Node to `dist/cli.js`, with its dependencies and
 * the two JSON schemas inside, so it runs with plain `node`.
 */

import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = import.meta.dir;
const result = await Bun.build({
  entrypoints: [join(root, "src", "cli.ts")],
  format: "esm",
  packages: "bundle",
  target: "node",
});
const output = result.success ? result.outputs[0] : undefined;
if (!output) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
mkdirSync(join(root, "dist"), { recursive: true });
const target = join(root, "dist", "cli.js");
writeFileSync(target, await output.text());
chmodSync(target, 0o755);
console.log(`built ${target}`);
