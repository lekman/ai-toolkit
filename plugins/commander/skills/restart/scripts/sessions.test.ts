// Tests how the restart scripts find the Herdr terminal of a session. Real
// processes stand in for claude and its launcher, and a fake `hc` answers from
// files, so no test reads or types into a real terminal.
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HERE = import.meta.dir;
let root: string;
let bin: string;
let sessions: string;
let started: { kill: () => void }[] = [];
let children: number[] = [];

function executable(path: string, body: string) {
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sessions-test-"));
  bin = join(root, "bin");
  sessions = join(root, "claude", "sessions");
  mkdirSync(bin);
  mkdirSync(sessions, { recursive: true });
  executable(
    join(bin, "hc"),
    `#!/bin/bash
case "$1" in
  ls) echo '{"terminals":[{"address":"t1"}]}' ;;
  get) cat "${root}/get-$2.json" ;;
  *) echo "$*" >>"${root}/calls.txt"; exit 1 ;;
esac
`,
  );
  executable(join(bin, "claude"), "#!/bin/bash\necho 2.1.0\n");
});
afterEach(() => {
  for (const pid of children) {
    try {
      process.kill(pid);
    } catch {
      // It has exited already.
    }
  }
  for (const p of started) p.kill();
  started = [];
  children = [];
  rmSync(root, { recursive: true, force: true });
});

/** A live process and its child, as the launcher and the version it starts. */
async function launcher() {
  const p = Bun.spawn(["bash", "-c", "sleep 60 & echo $!; wait"], {
    stdout: "pipe",
  });
  started.push(p);
  const { value } = await p.stdout.getReader().read();
  const child = Number(new TextDecoder().decode(value).trim());
  expect(child).toBeGreaterThan(1);
  children.push(child);
  return { parent: p.pid, child };
}

function sessionFile(pid: number, name: string) {
  writeFileSync(
    join(sessions, `${pid}.json`),
    JSON.stringify({
      cwd: root,
      entrypoint: "cli",
      name,
      pid,
      sessionId: `id-${name}`,
      startedAt: 0,
      status: "idle",
      version: "2.1.0",
    }),
  );
}

/** Makes terminal t1 show this process in its foreground. */
function foreground(pid: number, program = "/home/me/.local/bin/claude") {
  writeFileSync(
    join(root, "get-t1.json"),
    JSON.stringify({
      foreground: {
        argv: [program, "--name", "Builder"],
        cwd: root,
        pid,
      },
      labels: {},
      status: { app: "claude-code", state: "idle" },
    }),
  );
}

function bash(...args: string[]) {
  const run = Bun.spawnSync(["bash", ...args], {
    env: {
      ...process.env,
      CLAUDE_SESSIONS_DIR: sessions,
      HOME: root,
      PATH: `${bin}:${process.env.PATH}`,
    },
  });
  return {
    code: run.exitCode,
    out: run.stdout.toString(),
    all: run.stdout.toString() + run.stderr.toString(),
  };
}

/** Each session's name and the terminal it was found in. */
function found(): Record<string, string | null> {
  const { out } = bash(
    "-c",
    `. "${join(HERE, "lib.sh")}"; collect_sessions | jq -s 'map({(.name): .terminal}) | add'`,
  );
  return JSON.parse(out);
}

function restart(pid: number, sessionId: string, ...flags: string[]) {
  const plan = join(root, "plan.json");
  writeFileSync(
    plan,
    JSON.stringify({
      sessions: [
        {
          account: "~/.claude",
          action: "restart",
          cwd: root,
          label: "Builder",
          launch: ["claude", "--name", "Builder"],
          pid,
          sessionId,
          status: "idle",
          terminal: "t1",
          transcript: false,
        },
      ],
    }),
  );
  return bash(join(HERE, "restart.sh"), ...flags, "--plan", plan);
}

const dryRun = (pid: number) => restart(pid, "id-Builder", "--dry-run");

/** What a real run typed into a terminal. */
function typed(): string {
  const file = join(root, "calls.txt");
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

test("finds a session that is the terminal's foreground process", async () => {
  const { child } = await launcher();
  sessionFile(child, "Builder");
  foreground(child);
  expect(found()).toEqual({ Builder: "t1" });
});

test("finds a session whose launcher is the foreground process", async () => {
  const { parent, child } = await launcher();
  sessionFile(child, "Builder");
  foreground(parent);
  expect(found()).toEqual({ Builder: "t1" });
});

test("a session started by another session does not take its terminal", async () => {
  const { parent, child } = await launcher();
  sessionFile(parent, "Builder");
  sessionFile(child, "Helper");
  foreground(parent);
  expect(found()).toEqual({ Builder: "t1", Helper: null });
});

test("a dry run accepts a session under its launcher", async () => {
  const { parent, child } = await launcher();
  sessionFile(child, "Builder");
  foreground(parent);
  const { code, all } = dryRun(child);
  expect(all).not.toContain("no longer holds");
  expect(all).toContain("ready to restart");
  expect(code).toBe(0);
});

test("a dry run reports a terminal that holds another process", async () => {
  const { child } = await launcher();
  const other = await launcher();
  sessionFile(child, "Builder");
  foreground(other.parent);
  const { code, all } = dryRun(child);
  expect(all).toContain(`terminal t1 no longer holds pid ${child}`);
  expect(code).toBe(1);
});

test("a parent that is not claude does not give its child a terminal", async () => {
  const { parent, child } = await launcher();
  sessionFile(child, "Builder");
  foreground(parent, "/usr/bin/wrapper");
  expect(found()).toEqual({ Builder: null });
});

test("a real run types into the terminal that holds the session", async () => {
  const { parent, child } = await launcher();
  sessionFile(child, "Builder");
  foreground(parent);
  restart(child, "id-Builder");
  expect(typed()).toContain("keys t1 / e x i t enter");
});

test("a real run types nothing when the terminal holds another process", async () => {
  const { child } = await launcher();
  const other = await launcher();
  sessionFile(child, "Builder");
  foreground(other.parent);
  const { code, all } = restart(child, "id-Builder");
  expect(typed()).toBe("");
  expect(all).toContain("no longer holds this session");
  expect(code).toBe(1);
});

test("a real run types nothing when the process holds another session", async () => {
  const { parent, child } = await launcher();
  sessionFile(child, "Builder");
  foreground(parent);
  restart(child, "id-Earlier");
  expect(typed()).toBe("");
});

test("a real run starts the session in a new terminal when its terminal ended with it", async () => {
  const { child } = await launcher();
  sessionFile(child, "Builder");
  foreground(child);
  // A fake Herdr with state: /exit ends the session and its terminal, `run`
  // makes a shell terminal t2, and a line sent to t2 starts claude there.
  executable(
    join(bin, "hc"),
    `#!/bin/bash
echo "$*" >>"${root}/calls.txt"
case "$1" in
  ls) echo '{"terminals":[{"address":"t1"}]}' ;;
  get) cat "${root}/get-$2.json" ;;
  read) : ;;
  keys) kill ${child}; echo '{"state":"finished","foreground":null,"status":null}' >"${root}/get-t1.json" ;;
  run) echo '{"state":"live","foreground":{"argv":["-zsh"]},"status":null}' >"${root}/get-t2.json"
       echo '{"address":"t2"}' ;;
  send) [ "$2" = t2 ] || { echo '{"error":{"kind":"finished"}}'; exit 1; }
        echo '{"state":"live","foreground":{"argv":["claude"],"pid":1},"status":{"app":"claude-code","state":"idle"}}' >"${root}/get-t2.json" ;;
esac
`,
  );
  const { all } = restart(child, "id-Builder");
  expect(all).toContain(
    "t1 ended with its session; starting it again in new terminal t2",
  );
  expect(all).toContain("back in Herdr terminal t2");
  expect(all).not.toContain("PROBLEM");
  const calls = typed();
  expect(calls).toContain(`run --bg --json --keep`);
  expect(calls).toContain(`--cwd ${root}`);
  expect(calls).toMatch(/send t2 cd .* claude --name Builder/);
  expect(calls).not.toContain("send t1");
}, 60_000);

test("an epoch filename does not change the session start time", () => {
  sessionFile(process.pid, "Example");
  foreground(process.pid);
  executable(join(bin, "column"), "#!/bin/sh\ncat\n");
  // Model GNU date -r, which uses the named file instead of epoch seconds.
  executable(
    join(bin, "date"),
    '#!/bin/sh\nif [ "$1" = -r ] && [ -f "$2" ]; then echo wrong; else exec /bin/date "$@"; fi\n',
  );
  writeFileSync(join(root, "0"), "");
  const run = bash(
    "-c",
    'cd "$HOME" && TZ=UTC LC_ALL=C bash "$1"',
    "list",
    join(HERE, "list-sessions.sh"),
  );
  expect(run.code).toBe(0);
  expect(run.out).toContain("01 Jan 00:00");
});
