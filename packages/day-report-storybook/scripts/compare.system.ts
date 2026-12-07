/**
 * Compare new pictures of the stories with the saved ones in pictures/.
 *
 *   bun run build && bun run pictures:check
 *
 * It reads the new pictures from .generated/pictures/, or from the folder
 * after --fresh, and the saved ones from pictures/, or from the folder after
 * --saved. For each story that differs it writes the new picture with the
 * differing pixels in red to .generated/picture-diff/. The run fails when a
 * story differs, has no saved picture, or a saved picture has no story.
 */
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { PNG } from "pngjs";

import { compare, unmatched } from "./compare.ts";

const root = join(import.meta.dir, "..");
const option = (name: string, fallback: string) => {
  const at = process.argv.indexOf(name);
  return at > 0 && process.argv[at + 1]
    ? resolve(process.argv[at + 1]!)
    : join(root, fallback);
};
const savedDir = option("--saved", "pictures");
const freshDir = option("--fresh", ".generated/pictures");
const diffDir = join(root, ".generated/picture-diff");

const names = (dir: string) =>
  readdirSync(dir)
    .filter((name) => name.endsWith(".png"))
    .sort();
const read = (path: string) => {
  const png = PNG.sync.read(readFileSync(path));
  return {
    data: new Uint8Array(png.data),
    height: png.height,
    width: png.width,
  };
};

const saved = names(savedDir);
const fresh = names(freshDir);
const { extra, missing } = unmatched(saved, fresh);

rmSync(diffDir, { force: true, recursive: true });
const failures: string[] = [
  ...missing.map((name) => `${name}: the story has no saved picture`),
  ...extra.map((name) => `${name}: the saved picture has no story`),
];
for (const name of fresh.filter((n) => saved.includes(n))) {
  const result = compare(
    read(join(savedDir, name)),
    read(join(freshDir, name)),
  );
  if (result.same) continue;
  failures.push(`${name}: ${result.reason}`);
  if (result.marked) {
    mkdirSync(diffDir, { recursive: true });
    const png = new PNG({
      height: result.marked.height,
      width: result.marked.width,
    });
    png.data = Buffer.from(result.marked.data);
    writeFileSync(join(diffDir, name), PNG.sync.write(png));
  }
}

if (failures.length) {
  console.error(
    `pictures: ${failures.length} of ${fresh.length} stories do not match their saved picture`,
  );
  for (const line of failures) console.error(`  ${line}`);
  console.error(
    "The new pictures are in .generated/pictures/ and the differences in .generated/picture-diff/.",
  );
  console.error("See 'Pictures' in packages/day-report-storybook/README.md.");
  process.exit(1);
}
console.log(
  `day-report-storybook: ${fresh.length} stories match their saved pictures`,
);
