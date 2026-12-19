import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "find-session.sh");

type Terminal = {
  address: string;
  argv: string[];
  title?: string;
  state?: string;
};

let folder = "";

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "find-session-"));
  // A stand-in for the Herdr command: "hc ls --json" and "hc get <address> --json".
  writeFileSync(
    join(folder, "hc"),
    `#!/usr/bin/env bash
if [ "$1" = ls ]; then cat "$HC_FIXTURE/ls.json"; exit 0; fi
if [ "$1" = get ]; then cat "$HC_FIXTURE/$2.json" 2>/dev/null || exit 1; exit 0; fi
exit 1
`,
  );
  chmodSync(join(folder, "hc"), 0o755);
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

function find(name: string, terminals: Terminal[]) {
  writeFileSync(
    join(folder, "ls.json"),
    JSON.stringify({
      terminals: terminals.map(({ address }) => ({
        address,
        agent: "claude-code",
      })),
    }),
  );
  for (const terminal of terminals)
    writeFileSync(
      join(folder, `${terminal.address}.json`),
      JSON.stringify({
        address: terminal.address,
        title: terminal.title ?? "untitled",
        status: { state: terminal.state ?? "idle" },
        foreground: { argv: terminal.argv },
      }),
    );
  const run = Bun.spawnSync(["bash", script, name], {
    env: {
      ...process.env,
      PATH: `${folder}:${process.env.PATH}`,
      HC_FIXTURE: folder,
    },
  });
  return { out: run.stdout.toString().trim(), code: run.exitCode };
}

const shell = (line: string) => ["zsh", "-lc", line];

describe("find-session.sh reads the name from the command a terminal runs", () => {
  const forms: [string, string[]][] = [
    ["a plain argv", ["claude", "--name", "Ledger"]],
    ["a shell line with claude", shell("cd ~/work && claude --name Ledger")],
    [
      "a shell line with a path to claude",
      shell("cd ~/work && /opt/tools/bin/claude --name 'Ledger'"),
    ],
    [
      "a shell line that sets the account folder",
      shell(
        'cd ~/work && env -u X CLAUDE_CONFIG_DIR=~/.claude-second claude --name "Ledger" --resume abc',
      ),
    ],
    [
      "a shell line with a launcher",
      shell("cd ~/work && claude-nb --name Ledger"),
    ],
    [
      "a shell line with a launcher and single quotes",
      shell("cd ~/work && claude-nb --name 'Ledger'"),
    ],
    [
      "a shell line with a launcher and double quotes",
      shell('cd ~/work && claude-second_account --name "Ledger" --resume abc'),
    ],
    [
      "a shell line with a path to a launcher",
      shell("cd ~/work; ~/.local/bin/claude-nb --agent x --name Ledger"),
    ],
  ];

  for (const [label, argv] of forms)
    test(label, () => {
      const result = find("Ledger", [
        { address: "t1", argv, title: "something else", state: "working" },
      ]);
      expect(result).toEqual({ out: "t1\tworking", code: 0 });
    });

  test("a name with a space inside quotes", () => {
    const result = find("Ops Portal", [
      { address: "t2", argv: shell("claude-nb --name 'Ops Portal'") },
    ]);
    expect(result.out).toBe("t2\tidle");
  });

  test("a session without --name is matched by its terminal title", () => {
    const result = find("Ledger", [
      { address: "t3", argv: shell("claude-nb"), title: "Ledger" },
    ]);
    expect(result.out).toBe("t3\tidle");
  });

  test("the name in the command wins over the title", () => {
    const result = find("Ledger", [
      {
        address: "t4",
        argv: shell("claude-nb --name Other"),
        title: "Ledger",
      },
    ]);
    expect(result.out).toBe("");
  });

  test("a command that only ends in claude is not read as claude", () => {
    const result = find("Ledger", [
      { address: "t5", argv: shell("notclaude-nb --name Ledger") },
    ]);
    expect(result.out).toBe("");
  });

  test("two sessions with one name give two lines", () => {
    const result = find("Ledger", [
      { address: "t6", argv: ["claude", "--name", "Ledger"] },
      { address: "t7", argv: shell("claude-nb --name Ledger") },
    ]);
    expect(result.out.split("\n")).toEqual(["t6\tidle", "t7\tidle"]);
  });

  test("a terminal that cannot be read ends with code 3", () => {
    writeFileSync(
      join(folder, "ls.json"),
      JSON.stringify({
        terminals: [{ address: "gone", agent: "claude-code" }],
      }),
    );
    const run = Bun.spawnSync(["bash", script, "Ledger"], {
      env: {
        ...process.env,
        PATH: `${folder}:${process.env.PATH}`,
        HC_FIXTURE: folder,
      },
    });
    expect(run.exitCode).toBe(3);
  });
});
