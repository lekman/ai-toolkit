// Tests the fresh start of Commander: the checks that refuse it, the plan, and
// what a run types. A fake `hc` answers from files and records what it was
// asked to type, so no test reads or types into a real terminal.
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HERE = import.meta.dir;
let root: string;
let home: string;
let sessions: string;
let started: { kill: () => void }[] = [];

function executable(path: string, body: string) {
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

const LEDGER = `# Commander ledger

| Id       | Agent | Task    | Sent | Status | Updated | Result |
| -------- | ----- | ------- | ---- | ------ | ------- | ------ |
| H-0101-1 | Acme  | Release | x    | sent   | x       |        |
`;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "fresh-test-"));
  home = join(root, "home");
  sessions = join(home, ".claude", "sessions");
  mkdirSync(join(root, "bin"));
  mkdirSync(sessions, { recursive: true });
  mkdirSync(join(home, ".claude", "commander", "handovers"), {
    recursive: true,
  });
  executable(
    join(root, "bin", "hc"),
    `#!/bin/bash
case "$1" in
  ls) echo '{"terminals":[{"address":"t1"},{"address":"t2"}]}' ;;
  get) cat "${root}/get-$2.json" ;;
  *) echo "$*" >>"${root}/calls.txt"; exit 1 ;;
esac
`,
  );
  executable(join(root, "bin", "claude"), "#!/bin/bash\necho 2.1.0\n");
  writeFileSync(
    join(home, ".claude", "commander.json"),
    JSON.stringify({ charter: "~/Vault/Charter.md", commander: "Commander" }),
  );
  mkdirSync(join(home, "Vault"));
  writeFileSync(join(home, "Vault", "Charter.md"), "# Charter\n");
  writeFileSync(handover(), "# Commander handover\n");
  writeFileSync(join(home, ".claude", "commander", "ledger.md"), LEDGER);
});
afterEach(() => {
  for (const p of started) p.kill();
  started = [];
  rmSync(root, { recursive: true, force: true });
});

const handover = () =>
  join(home, ".claude", "commander", "handovers", "Commander.md");

function run(...args: string[]) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    CLAUDE_SESSIONS_DIR: sessions,
    HOME: home,
    PATH: `${join(root, "bin")}:${process.env.PATH}`,
    TMPDIR: root,
  };
  delete env.COMMANDER_HOME;
  delete env.COMMANDER_ROSTER;
  delete env.COMMANDER_HANDOVER_MAX_MIN;
  const r = Bun.spawnSync(args, { env });
  return { all: r.stdout.toString() + r.stderr.toString(), code: r.exitCode };
}

/** A live process that stands in for a claude session in a terminal. */
function session(terminal: string, name: string, argv: string[]) {
  const p = Bun.spawn(["sleep", "60"]);
  started.push(p);
  writeFileSync(
    join(sessions, `${p.pid}.json`),
    JSON.stringify({
      cwd: root,
      entrypoint: "cli",
      name,
      pid: p.pid,
      sessionId: `id-${name}`,
      status: "idle",
      version: "2.1.0",
    }),
  );
  writeFileSync(
    join(root, `get-${terminal}.json`),
    JSON.stringify({
      foreground: { argv, cwd: root, pid: p.pid },
      labels: {},
      status: { app: "claude-code", state: "idle" },
    }),
  );
  return p.pid;
}

const fresh = (...flags: string[]) =>
  run("bash", join(HERE, "fresh.sh"), ...flags);
/** The plan of the run's own folder, or of the path a test gave plan.sh. */
function planFile(): string {
  const dir = readdirSync(root).find((n) => n.startsWith("commander-fresh."));
  return join(root, dir ?? "", "restart-plan.json");
}
const plan = () => JSON.parse(readFileSync(planFile(), "utf8"));
const typed = () =>
  existsSync(join(root, "calls.txt"))
    ? readFileSync(join(root, "calls.txt"), "utf8")
    : "";

function twoSessions() {
  session("t1", "Commander", [
    "claude",
    "--agent",
    "commander:commander",
    "--name",
    "Commander",
    "--resume",
    "id-old",
  ]);
  session("t2", "Builder", ["claude", "--name", "Builder"]);
}

test("refuses without a charter key, and says how to add one", () => {
  writeFileSync(join(home, ".claude", "commander.json"), "{}");
  const { all, code } = fresh("--dry-run");
  expect(code).toBe(1);
  expect(all).toContain('has no "charter" key');
  expect(existsSync(planFile())).toBe(false);
});

test("refuses when the charter file is missing", () => {
  rmSync(join(home, "Vault", "Charter.md"));
  const { all, code } = fresh("--dry-run");
  expect(code).toBe(1);
  expect(all).toContain("Charter.md is missing or empty");
});

test("refuses a handover that is older than 30 minutes", () => {
  const old = new Date(Date.now() - 45 * 60_000);
  utimesSync(handover(), old, old);
  const { all, code } = fresh("--dry-run");
  expect(code).toBe(1);
  expect(all).toMatch(/was written 4\d minutes ago/);
});

test("refuses and lists a ledger row that a fresh start would lose", () => {
  writeFileSync(
    join(home, ".claude", "commander", "ledger.md"),
    `${LEDGER}| H-0101-2 | Globex | Importer | | queued | x | worker busy |\n`,
  );
  const { all, code } = fresh("--dry-run");
  expect(code).toBe(1);
  expect(all).toContain(
    "PROBLEM: ledger row H-0101-2 (Globex): queued, and briefs/H-0101-2.md is missing",
  );
});

test("plans a fresh Commander and leaves every other session", () => {
  twoSessions();
  const { all, code } = fresh("--dry-run");
  expect(all).not.toContain("PROBLEM");
  expect(code).toBe(0);
  const byName = Object.fromEntries(
    plan().sessions.map((s: { label: string }) => [s.label, s]),
  );
  expect(byName.Commander.action).toBe("restart");
  expect(byName.Commander.fresh).toBe(true);
  expect(byName.Commander.launch).toEqual([
    "claude",
    "--agent",
    "commander:commander",
    "--name",
    "Commander",
  ]);
  expect(byName.Builder.action).toBe("leave");
  expect(plan().backgroundWork).toBe("stop");
});

test("the dry run shows a launch with the boot prompt and no resume", () => {
  twoSessions();
  const { all } = fresh("--dry-run");
  const line = all.split("\n").find((l) => l.includes("would send to t1"));
  expect(line).toContain("--name Commander -- You\\ are\\ Commander");
  expect(line).toContain("Vault/Charter.md");
  expect(line).not.toContain("--resume");
  expect(all).toContain('would choose "Exit and stop tasks"');
  expect(typed()).toBe("");
});

test("a Commander found by its name gets the agent flag", () => {
  session("t1", "commander", ["claude", "--name", "commander"]);
  session("t2", "Builder", ["claude", "--name", "Builder"]);
  expect(fresh("--dry-run").code).toBe(0);
  const s = plan().sessions.find((x: { fresh: boolean }) => x.fresh);
  expect(s.launch.slice(-2)).toEqual(["--agent", "commander:commander"]);
});

test("refuses when no Commander session runs in a terminal", () => {
  session("t2", "Builder", ["claude", "--name", "Builder"]);
  writeFileSync(join(root, "get-t1.json"), "{}");
  const { all, code } = fresh("--dry-run");
  expect(code).toBe(4);
  expect(all).toContain("found 0");
});

test("a plan without the fresh option marks no session fresh", () => {
  twoSessions();
  run("bash", join(HERE, "plan.sh"), "--out", join(root, "restart-plan.json"));
  expect(plan().sessions.some((s: { fresh: boolean }) => s.fresh)).toBe(false);
  const commander = plan().sessions.find(
    (s: { label: string }) => s.label === "Commander",
  );
  expect(commander.launch).not.toContain("--resume");
  expect(commander.action).toBe("restart");
});

test("a plan with --only restarts the named session and leaves the rest", () => {
  twoSessions();
  const out = join(root, "restart-plan.json");
  run("bash", join(HERE, "plan.sh"), "--only", "builder", "--out", out);
  const sessions = JSON.parse(readFileSync(out, "utf8")).sessions;
  const by = (label: string) =>
    sessions.find((s: { label: string }) => s.label === label);
  expect(by("Builder").action).toBe("restart");
  expect(by("Commander").action).toBe("leave");
  expect(by("Commander").reason).toBe("not named in --only");
});

test("a plan with --model restarts with that model in place of the old one", () => {
  session("t1", "Builder", ["claude", "--model", "opus", "--name", "Builder"]);
  writeFileSync(join(root, "get-t2.json"), "{}");
  const out = join(root, "restart-plan.json");
  run("bash", join(HERE, "plan.sh"), "--model", "sonnet", "--out", out);
  const [builder] = JSON.parse(readFileSync(out, "utf8")).sessions;
  expect(builder.launch).toEqual([
    "claude",
    "--name",
    "Builder",
    "--model",
    "sonnet",
  ]);
});

test("a plan refuses an empty --only, and --only with a fresh start", () => {
  twoSessions();
  const out = join(root, "restart-plan.json");
  expect(
    run("bash", join(HERE, "plan.sh"), "--only", " , ", "--out", out).code,
  ).toBe(2);
  expect(
    run("bash", join(HERE, "plan.sh"), "--only", "\t", "--out", out).code,
  ).toBe(2);
  writeFileSync(join(root, "boot.md"), "Start.\n");
  const both = run(
    "bash",
    join(HERE, "plan.sh"),
    "--only",
    "Builder",
    "--fresh-prompt",
    join(root, "boot.md"),
    "--out",
    out,
  );
  expect(both.code).toBe(2);
});

test("a plan warns about a name in --only that no session has", () => {
  twoSessions();
  const out = join(root, "restart-plan.json");
  const r = run(
    "bash",
    join(HERE, "plan.sh"),
    "--only",
    "Buidler",
    "--out",
    out,
  );
  expect(r.all).toContain("--only: no session is named buidler");
});
