import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const hooks = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8"));
const command = hooks.hooks.SessionStart[0].hooks[0].command;
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pickup-"));
  mkdirSync(join(dir, ".tmp"));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

function pickup(body: string) {
  writeFileSync(join(dir, ".tmp/session-handover.md"), body);
  const run = Bun.spawnSync(["bash", "-c", command], {
    cwd: dir,
    env: {
      CLAUDE_PLUGIN_ROOT: root,
      PATH: `${dir}:${process.env.PATH}`,
      PICKUP: command,
    },
  });
  expect(run.exitCode).toBe(0);
  return run.stdout.toString();
}

test("only one reader receives a handover", () => {
  // Start a second reader after the first cat but before it returns.
  writeFileSync(
    join(dir, "cat"),
    `#!/bin/sh
/bin/cat "$@" || exit 1
if [ -z "$INNER" ]; then INNER=1 bash -c "$PICKUP" > second; fi
`,
    { mode: 0o755 },
  );
  expect(pickup("Only once")).toContain("Only once");
  expect(readFileSync(join(dir, "second"), "utf8")).toBe("");
});

test("two handovers in one second remain replayable", () => {
  writeFileSync(join(dir, "date"), "#!/bin/sh\necho 20261227-200000\n", {
    mode: 0o755,
  });
  const paths = ["first", "second"].map((body) => {
    const match = pickup(body).match(/archived to (.*?\.md) /);
    expect(match).not.toBeNull();
    return join(dir, match![1]!);
  });
  expect(paths.map((path) => readFileSync(path, "utf8"))).toEqual([
    "first",
    "second",
  ]);
});
