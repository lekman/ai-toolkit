// Tests for the restore skill. The decisions live in jq files and run here on
// sample input. The scripts run against a fake `hc`, a fake `herdr-app` and a
// fake `ssh-add` that answer from files, so no test needs Herdr, a terminal or
// an SSH agent, and none types into a real terminal.
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HERE = import.meta.dir;
const RESTART = join(HERE, "..", "..", "restart", "scripts");
const NOW = 1_800_000_000;
const DAY = 86_400;

/** Runs a jq file with named JSON arguments and optional input. */
function jq(
  file: string,
  args: Record<string, unknown>,
  input?: unknown,
  extra: string[] = [],
) {
  const argv = ["jq", "-c", ...extra, "-L", RESTART];
  for (const [k, v] of Object.entries(args))
    argv.push("--argjson", k, JSON.stringify(v));
  if (input === undefined) argv.push("-n");
  argv.push("-f", join(HERE, file));
  const run = Bun.spawnSync(argv, {
    stdin:
      input === undefined
        ? undefined
        : new TextEncoder().encode(JSON.stringify(input)),
  });
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return JSON.parse(run.stdout.toString());
}

// ---- guard.jq: when a snapshot may replace the last list ------------------

const list = (boot: number, ...ids: string[]) => ({
  bootTime: boot,
  sessions: ids.map((sessionId) => ({ sessionId })),
});

test("the first list is always written", () => {
  const d = jq("guard.jq", {
    force: false,
    new: list(2, "a"),
    old: null,
    restored: null,
  });
  expect(d).toMatchObject({ changed: true, keepPrevious: false, write: true });
});

test("after this boot's restore a shorter list replaces the last one and keeps it beside", () => {
  const d = jq("guard.jq", {
    force: false,
    new: list(2, "a"),
    old: list(2, "a", "b"),
    restored: 2,
  });
  expect(d).toMatchObject({ keepPrevious: true, write: true });
});

test("a list written in this boot still holds its sessions until the restore has run", () => {
  // All sessions from before the boot were open at the first snapshot, so that
  // list carries this boot's time. One closes before the restore reads it.
  const d = jq("guard.jq", {
    force: false,
    new: list(3, "a"),
    old: list(3, "a", "b"),
    restored: 2,
  });
  expect(d.write).toBe(false);
});

test("an older capture never replaces a newer list", () => {
  const d = jq("guard.jq", {
    force: false,
    new: { ...list(2, "a"), recordedAt: 100 },
    old: { ...list(2, "a", "b"), recordedAt: 200 },
    restored: 2,
  });
  expect(d.write).toBe(false);
  expect(d.reason).toContain("captured after");
});

test("after a boot a shorter list is held until the restore has run", () => {
  const held = jq("guard.jq", {
    force: false,
    new: list(3),
    old: list(2, "a", "b"),
    restored: 2,
  });
  expect(held.write).toBe(false);
  expect(held.reason).toContain("has not run");

  const after = jq("guard.jq", {
    force: false,
    new: list(3, "a"),
    old: list(2, "a", "b"),
    restored: 3,
  });
  expect(after).toMatchObject({ keepPrevious: true, write: true });
});

test("after a boot a list that holds every last session is written", () => {
  const d = jq("guard.jq", {
    force: false,
    new: list(3, "b", "a", "c"),
    old: list(2, "a", "b"),
    restored: null,
  });
  expect(d).toMatchObject({ keepPrevious: false, write: true });
});

test("force writes over the hold", () => {
  const d = jq("guard.jq", {
    force: true,
    new: list(3),
    old: list(2, "a"),
    restored: null,
  });
  expect(d.write).toBe(true);
});

test("an unchanged list is not reported as changed", () => {
  const d = jq("guard.jq", {
    force: false,
    new: list(2, "b", "a"),
    old: list(2, "a", "b"),
    restored: null,
  });
  expect(d.changed).toBe(false);
});

// ---- record.jq: what a snapshot keeps --------------------------------------
// snapshot.sh slurps the sessions collect_sessions prints; here they arrive as one array.

const collected = (over: Record<string, unknown>) => ({
  account: "~/.claude",
  argv: ["claude", "--resume", "old-id", "--name", "Halcyon"],
  commander: false,
  configDir: "/home/u/.claude",
  configEnv: null,
  cwd: "/work/halcyon",
  entrypoint: "cli",
  label: "Halcyon",
  name: "Halcyon",
  named: true,
  pid: 100,
  rc: true,
  sessionId: "s-halcyon",
  space: "sp1",
  tab: "tb1",
  terminal: "t3",
  transcript: true,
  transcriptAt: NOW - 60,
  where: "Halcyon Labs / Planning",
  ...over,
});

test("a snapshot keeps CLI sessions in local Herdr terminals with their resume line", () => {
  const doc = jq("record.jq", { boot: 2, now: NOW }, [
    collected({}),
    collected({
      entrypoint: "claude-desktop",
      sessionId: "s-desktop",
      terminal: null,
    }),
    collected({ sessionId: "s-remote", terminal: "server/t4" }),
    collected({ argv: ["/bin/zsh", "-l"], sessionId: "s-shell" }),
  ]);
  expect(doc.bootTime).toBe(2);
  expect(doc.recordedAt).toBe(NOW);
  expect(doc.sessions.map((s: { sessionId: string }) => s.sessionId)).toEqual([
    "s-halcyon",
  ]);
  expect(doc.sessions[0]).toMatchObject({
    launch: ["claude", "--name", "Halcyon", "--remote-control", "Halcyon"],
    spaceName: "Halcyon Labs",
    tabName: "Planning",
    terminal: "t3",
  });
});

// ---- launch.jq: the line that starts a session again -----------------------

/** The launch argv for an argv, from the restart scripts' launch.jq. */
function launch(argv: string[]): string[] {
  const run = Bun.spawnSync([
    "jq",
    "-nc",
    "-L",
    RESTART,
    "--argjson",
    "argv",
    JSON.stringify(argv),
    'include "launch"; launch({argv: $argv, named: false, rc: false, label: null})',
  ]);
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return JSON.parse(run.stdout.toString());
}

test("the launch line leaves out the prompt and keeps each flag's value", () => {
  expect(launch(["claude", "Run the build"])).toEqual(["claude"]);
  expect(launch(["claude", "--name", "Alpha", "Run the build"])).toEqual([
    "claude",
    "--name",
    "Alpha",
  ]);
  expect(
    launch([
      "claude",
      "--dangerously-skip-permissions",
      "--model",
      "opus",
      "fix it",
    ]),
  ).toEqual(["claude", "--dangerously-skip-permissions", "--model", "opus"]);
  expect(launch(["claude", "--add-dir", "a", "b", "--verbose", "go"])).toEqual([
    "claude",
    "--add-dir",
    "a",
    "b",
    "--verbose",
  ]);
  expect(launch(["claude", "--remote-control", "Acme"])).toEqual([
    "claude",
    "--remote-control",
    "Acme",
  ]);
  expect(launch(["claude", "--name", "A", "--", "a prompt"])).toEqual([
    "claude",
    "--name",
    "A",
  ]);
});

test("the launch line leaves out the old resume, a fork and a fixed session id", () => {
  expect(launch(["claude", "--resume", "A", "--fork-session"])).toEqual([
    "claude",
  ]);
  expect(launch(["claude", "--session-id", "u1", "--name", "X"])).toEqual([
    "claude",
    "--name",
    "X",
  ]);
  expect(launch(["claude", "--resume", "--name", "X"])).toEqual([
    "claude",
    "--name",
    "X",
  ]);
  expect(
    launch(["claude", "-c", "--resume=abc", "--agent=commander:commander"]),
  ).toEqual(["claude", "--agent=commander:commander"]);
});

// ---- choose.jq: what the restore does with each session ---------------------

const recorded = (over: Record<string, unknown>) => ({
  commander: false,
  configDir: "/home/u/.claude",
  configEnv: null,
  cwd: "/work/kestrel",
  label: "Kestrel",
  launch: ["claude", "--name", "Kestrel"],
  sessionId: "s-kestrel",
  space: "sp1",
  spaceName: "Kestrel Freight",
  tab: "tb1",
  tabName: "Routes",
  terminal: "t5",
  ...over,
});

const facts = (over: Record<string, unknown> = {}) => ({
  allowStale: false,
  folders: { "/work/kestrel": true, "/work/larchwood": true },
  now: NOW,
  open: [],
  selfSession: null,
  selfTerminal: null,
  spaces: [
    { id: "sp1", name: "Kestrel Freight" },
    { id: "sp2", name: "Larchwood Studio" },
  ],
  terminals: [{ address: "t5", shell: true, space: "sp1", tab: "tb1" }],
  transcripts: { "s-kestrel": NOW - 600 },
  ...over,
});

const choose = (sessions: unknown[], f: Record<string, unknown>) =>
  jq("choose.jq", { facts: f }, { sessions });

test("a session resumes in its own terminal when that sits at a shell", () => {
  const [d] = choose([recorded({})], facts());
  expect(d).toMatchObject({
    action: "resume",
    target: { address: "t5", kind: "terminal" },
  });
});

test("a running session is left alone", () => {
  const [d] = choose([recorded({})], facts({ open: ["s-kestrel"] }));
  expect(d).toMatchObject({ action: "running", reason: "already running" });
});

test("a transcript older than 24 hours is skipped unless stale is allowed", () => {
  const old = facts({ transcripts: { "s-kestrel": NOW - DAY - 1 } });
  const [skipped] = choose([recorded({})], old);
  expect(skipped.action).toBe("skip");
  expect(skipped.reason).toContain("over 24 h ago");
  const [allowed] = choose([recorded({})], { ...old, allowStale: true });
  expect(allowed.action).toBe("resume");
});

test("a session with no transcript starts fresh", () => {
  const [d] = choose([recorded({})], facts({ transcripts: {} }));
  expect(d.action).toBe("start");
});

test("a session whose folder is gone is skipped", () => {
  const [d] = choose([recorded({})], facts({ folders: {} }));
  expect(d.action).toBe("skip");
  expect(d.reason).toContain("no longer exists");
});

test("a busy terminal gives a new tab in the same space, named after the old tab", () => {
  const busy = facts({
    terminals: [{ address: "t5", shell: false, space: "sp1", tab: "tb1" }],
  });
  const [d] = choose([recorded({})], busy);
  expect(d.target).toEqual({ kind: "tab", name: "Routes", space: "sp1" });
});

test("a tab with Herdr's own number as its name gets no name", () => {
  const busy = facts({ terminals: [] });
  const [d] = choose([recorded({ tabName: "2" })], busy);
  expect(d.target).toEqual({ kind: "tab", name: null, space: "sp1" });
});

test("another terminal at a shell in the same tab is used when the address changed", () => {
  const moved = facts({
    terminals: [{ address: "t9", shell: true, space: "sp1", tab: "tb1" }],
  });
  const [d] = choose([recorded({})], moved);
  expect(d.target).toEqual({ address: "t9", kind: "terminal" });
});

test("a shell in a tab with the same id in another space is not used", () => {
  const other = facts({
    terminals: [{ address: "t9", shell: true, space: "sp2", tab: "tb1" }],
  });
  const [d] = choose([recorded({})], other);
  expect(d.target.kind).toBe("tab");
});

test("a terminal with the same address in another space is not used", () => {
  const other = facts({
    terminals: [{ address: "t5", shell: true, space: "sp2", tab: "tb7" }],
  });
  const [d] = choose([recorded({})], other);
  expect(d.target.kind).toBe("tab");
});

test("a space found only by name is used, and a missing space is made again", () => {
  const renamed = facts({
    spaces: [{ id: "sp9", name: "Kestrel Freight" }],
    terminals: [],
  });
  expect(choose([recorded({})], renamed)[0].target).toEqual({
    kind: "tab",
    name: "Routes",
    space: "sp9",
  });
  const gone = facts({ spaces: [], terminals: [] });
  expect(choose([recorded({})], gone)[0].target).toEqual({
    kind: "space",
    name: "Kestrel Freight",
  });
});

test("without the Herdr window a session gets a terminal with no tab", () => {
  const [d] = choose([recorded({})], facts({ spaces: null, terminals: [] }));
  expect(d.target).toEqual({ kind: "detached", space: "sp1" });
});

test("the terminal and session running the restore are never typed into", () => {
  const self = facts({ selfSession: "s-kestrel", selfTerminal: "t5" });
  expect(choose([recorded({})], self)[0].action).toBe("running");
  const sameTerminal = facts({ selfTerminal: "t5" });
  expect(choose([recorded({})], sameTerminal)[0].target.kind).toBe("tab");
});

test("no terminal is given to two sessions, and each session counts once", () => {
  const two = [
    recorded({}),
    recorded({ label: "Kestrel 2", sessionId: "s-two" }),
    recorded({}),
  ];
  const out = choose(
    two,
    facts({ transcripts: { "s-kestrel": NOW, "s-two": NOW } }),
  );
  expect(out).toHaveLength(2);
  expect(out[0].target).toEqual({ address: "t5", kind: "terminal" });
  expect(out[1].target.kind).toBe("tab");
});

test("Commander sessions come last and the rest keep their order", () => {
  const out = choose(
    [
      recorded({ commander: true, label: "Commander", sessionId: "s-c" }),
      recorded({ label: "B", sessionId: "s-b" }),
      recorded({ label: "A", sessionId: "s-a" }),
    ],
    facts(),
  );
  expect(out.map((d: { label: string }) => d.label)).toEqual([
    "B",
    "A",
    "Commander",
  ]);
});

// ---- machines.jq: which machines to log in ---------------------------------

test("machines in needs_login are found from hc machine ls", () => {
  const out = jq(
    "machines.jq",
    {},
    {
      machines: [
        { name: "builder", state: "needs_login", target: "u@builder.example" },
        { name: "archive", state: "connected", target: "u@archive.example" },
        { name: "lab", state: "unreachable", target: "u@lab.example" },
        { name: "studio", state: "needs_login", target: "u@10.0.0.9" },
      ],
    },
  );
  expect(out.login).toEqual(["builder", "studio"]);
  expect(out.all).toHaveLength(4);
});

test("no machines gives an empty list", () => {
  expect(jq("machines.jq", {}, {}).login).toEqual([]);
});

// ---- render.jq: the notification line --------------------------------------

test("the summary counts sessions and names the machines", () => {
  const run = Bun.spawnSync(
    ["jq", "-r", "--arg", "mode", "summary", "-f", join(HERE, "render.jq")],
    {
      stdin: new TextEncoder().encode(
        JSON.stringify({
          machines: [
            { name: "builder", outcome: "reconnected" },
            { name: "studio", outcome: "not reconnected" },
          ],
          sessions: [
            { outcome: "restarted" },
            { outcome: "started fresh" },
            { outcome: "already running" },
            { outcome: "skipped" },
          ],
        }),
      ),
    },
  );
  expect(run.stdout.toString().trim()).toBe(
    "Sessions: 2 restarted, 1 already running, 1 skipped. Reconnected builder. Not reconnected: studio.",
  );
});

// ---- The scripts, against fake hc, herdr-app and ssh-add --------------------

let root = "";
let fake = "";
let home = "";
let claude = "";
let sleepers: ReturnType<typeof Bun.spawn>[] = [];

/** The environment without the Herdr caller variables of the session running the tests. */
function environment(
  over: Record<string, string> = {},
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (value !== undefined && !key.startsWith("HC_")) env[key] = value;
  return {
    ...env,
    CLAUDE_SESSIONS_DIR: join(claude, "sessions"),
    COMMANDER_BOOT_TIME: "2000",
    COMMANDER_HOME: home,
    COMMANDER_SSH_AGENT: join(root, "agent.sock"),
    PATH: `${fake}:${process.env.PATH}`,
    ...over,
  };
}

function script(
  name: string,
  args: string[],
  over: Record<string, string> = {},
) {
  const run = Bun.spawnSync(["bash", join(HERE, name), ...args], {
    env: environment(over),
  });
  return {
    code: run.exitCode,
    out: run.stdout.toString() + run.stderr.toString(),
  };
}

function executable(path: string, body: string) {
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

/** A live process standing in for a claude, and its session file. */
function session(
  id: string,
  name: string,
  terminal: string,
  cwd: string,
  argv: string[],
) {
  const p = Bun.spawn(["sleep", "60"]);
  sleepers.push(p);
  writeFileSync(
    join(claude, "sessions", `${p.pid}.json`),
    JSON.stringify({
      cwd,
      entrypoint: "cli",
      name,
      nameSource: "user",
      pid: p.pid,
      sessionId: id,
      status: "idle",
      version: "2.1.0",
    }),
  );
  writeFileSync(
    join(fake, `get-${terminal}.json`),
    JSON.stringify({
      foreground: { argv, cwd, pid: p.pid },
      labels: {
        "herdr.space": "sp1",
        "herdr.tab": `tb-${terminal}`,
        where: `Meridian Bank / ${name}`,
      },
      state: "live",
      status: { app: "claude-code", state: "idle" },
    }),
  );
  return p.pid;
}

function terminals(addresses: string[]) {
  writeFileSync(
    join(fake, "ls.json"),
    JSON.stringify({
      terminals: addresses.map((address) => ({ address, state: "live" })),
    }),
  );
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "restore-"));
  fake = join(root, "bin");
  home = join(root, "commander");
  claude = join(root, "claude");
  for (const d of [
    fake,
    home,
    join(claude, "sessions"),
    join(claude, "projects", "p"),
  ])
    mkdirSync(d, { recursive: true });
  // hc answers ls, get and machine ls from files, and logs every other call.
  executable(
    join(fake, "hc"),
    `#!/bin/bash
d="$(dirname "$0")"
case "$1" in
  ls) cat "$d/ls.json" ;;
  get) cat "$d/get-$2.json" 2>/dev/null || exit 1 ;;
  machine) if [ "$2" = ls ]; then cat "$d/machines.json"; else echo "$*" >>"$d/calls.txt"; fi ;;
  *) echo "$*" >>"$d/calls.txt" ;;
esac
`,
  );
  executable(
    join(fake, "herdr-app"),
    `#!/bin/bash
d="$(dirname "$0")"
[ "$1" = ls ] && { echo '{"spaces":[{"id":"sp1","name":"Meridian Bank"}]}'; exit 0; }
echo "$*" >>"$d/calls.txt"
`,
  );
  // The agent offers no keys.
  executable(
    join(fake, "ssh-add"),
    "#!/bin/bash\necho 'The agent has no identities.'\nexit 1\n",
  );
  writeFileSync(
    join(fake, "machines.json"),
    JSON.stringify({
      machines: [
        { name: "builder", state: "needs_login", target: "u@builder.example" },
        { name: "archive", state: "connected", target: "u@archive.example" },
      ],
    }),
  );
});

afterEach(() => {
  for (const p of sleepers) p.kill();
  sleepers = [];
  rmSync(root, { force: true, recursive: true });
});

test("the snapshot records the sessions and holds the list after a boot", () => {
  const a = session("s-a", "Alpha", "t1", root, ["claude", "--name", "Alpha"]);
  session("s-b", "Beta", "t2", root, ["claude", "--remote-control"]);
  terminals(["t1", "t2"]);

  const first = script("snapshot.sh", []);
  expect(first.code).toBe(0);
  expect(first.out).toContain("Recorded 2 sessions");
  const listFile = join(home, "last-sessions.json");
  const recordedList = JSON.parse(readFileSync(listFile, "utf8"));
  expect(recordedList.bootTime).toBe(2000);
  expect(
    recordedList.sessions.map((s: { label: string }) => s.label).sort(),
  ).toEqual(["Alpha", "Beta"]);

  // A reboot: one session is gone, and no restore has run yet.
  rmSync(join(claude, "sessions", `${a}.json`));
  terminals(["t2"]);
  const held = script("snapshot.sh", [], { COMMANDER_BOOT_TIME: "3000" });
  expect(held.out).toContain("Held the last list");
  expect(JSON.parse(readFileSync(listFile, "utf8")).sessions).toHaveLength(2);

  // Once the restore for this boot has run, the shorter list is written and the old one kept.
  writeFileSync(
    join(home, "last-restore.json"),
    JSON.stringify({ bootTime: 3000, herdr: true }),
  );
  const after = script("snapshot.sh", [], { COMMANDER_BOOT_TIME: "3000" });
  expect(after.out).toContain("Recorded 1 sessions");
  expect(JSON.parse(readFileSync(listFile, "utf8")).sessions).toHaveLength(1);
  expect(existsSync(join(home, "last-sessions.previous.json"))).toBe(true);
});

test("the snapshot keeps the last list when Herdr does not answer", () => {
  writeFileSync(
    join(home, "last-sessions.json"),
    JSON.stringify(list(2000, "s-a")),
  );
  executable(join(fake, "hc"), "#!/bin/bash\nexit 1\n");
  const run = script("snapshot.sh", []);
  expect(run.out).toContain("Herdr is not available");
  expect(
    JSON.parse(readFileSync(join(home, "last-sessions.json"), "utf8")).sessions,
  ).toHaveLength(1);
});

test("the snapshot keeps the last list when a terminal cannot be read", () => {
  session("s-a", "Alpha", "t1", root, ["claude", "--name", "Alpha"]);
  session("s-b", "Beta", "t2", root, ["claude"]);
  terminals(["t1", "t2"]);
  writeFileSync(
    join(home, "last-restore.json"),
    JSON.stringify({ bootTime: 2000, herdr: true }),
  );
  expect(script("snapshot.sh", []).code).toBe(0);
  // hc get fails for t1, so Alpha is not seen. It must not drop out of the list.
  rmSync(join(fake, "get-t1.json"));
  const run = script("snapshot.sh", []);
  expect(run.code).toBe(1);
  expect(run.out).toContain("Could not read every Herdr terminal");
  expect(
    JSON.parse(readFileSync(join(home, "last-sessions.json"), "utf8")).sessions,
  ).toHaveLength(2);
});

test("the snapshot fails loudly when it cannot write the list", () => {
  session("s-a", "Alpha", "t1", root, ["claude"]);
  terminals(["t1"]);
  const locked = join(root, "locked");
  mkdirSync(locked);
  chmodSync(locked, 0o555);
  const run = script("snapshot.sh", ["--out", join(locked, "list.json")]);
  chmodSync(locked, 0o755);
  expect(run.code).toBe(1);
  expect(run.out).toContain("Could not write");
  expect(run.out).not.toContain("Recorded");
  expect(existsSync(join(home, "snapshot.lock"))).toBe(false);
});

test("a restore that cannot read its list types nothing and leaves the boot pending", () => {
  terminals([]);
  writeFileSync(join(home, "last-sessions.json"), "{ not json");
  executable(join(fake, "notify"), "#!/bin/bash\n");
  const run = script("restore.sh", ["--key-wait", "0"], {
    COMMANDER_NOTIFY: join(fake, "notify"),
  });
  expect(run.code).toBe(1);
  expect(run.out).toContain("could not decide what to restore");
  const result = JSON.parse(
    readFileSync(join(home, "last-restore.json"), "utf8"),
  );
  expect(result).toMatchObject({ complete: false, herdr: false });
  expect(existsSync(join(fake, "calls.txt"))).toBe(false);
}, 60_000);

test("machine outcomes come from each machine's state after the wait", () => {
  terminals([]);
  // The first machine ls finds both in needs_login; later ones find Herdr has
  // reconnected builder by itself and studio unreachable.
  writeFileSync(
    join(fake, "machines.json"),
    JSON.stringify({
      machines: [
        { name: "builder", state: "needs_login", target: "u@builder.example" },
        { name: "studio", state: "needs_login", target: "u@studio.example" },
      ],
    }),
  );
  writeFileSync(
    join(fake, "machines-later.json"),
    JSON.stringify({
      machines: [
        { name: "builder", state: "connected", target: "u@builder.example" },
        { name: "studio", state: "unreachable", target: "u@studio.example" },
      ],
    }),
  );
  executable(
    join(fake, "hc"),
    `#!/bin/bash
d="$(dirname "$0")"
case "$1" in
  ls) cat "$d/ls.json" ;;
  machine)
    if [ "$2" != ls ]; then echo "$*" >>"$d/calls.txt"; exit 0; fi
    if [ -e "$d/seen" ]; then cat "$d/machines-later.json"; else touch "$d/seen"; cat "$d/machines.json"; fi ;;
  *) echo "$*" >>"$d/calls.txt" ;;
esac
`,
  );
  executable(join(fake, "notify"), "#!/bin/bash\n");
  const run = script("restore.sh", ["--key-wait", "0"], {
    COMMANDER_NOTIFY: join(fake, "notify"),
  });
  expect(run.code).toBe(0);
  const result = JSON.parse(
    readFileSync(join(home, "last-restore.json"), "utf8"),
  );
  expect(result.machines).toEqual([
    {
      detail: "Herdr reconnected it by itself (connected)",
      name: "builder",
      outcome: "already connected",
    },
    { detail: "unreachable", name: "studio", outcome: "not reconnected" },
  ]);
  expect(existsSync(join(fake, "calls.txt"))).toBe(false);
}, 60_000);

test("the installer leaves a pending restore pending", () => {
  const over = {
    COMMANDER_LOG_DIR: join(root, "logs"),
    COMMANDER_NO_LAUNCHCTL: "1",
    LAUNCH_AGENTS_DIR: join(root, "LaunchAgents"),
  };
  executable(join(fake, "claude"), "#!/bin/bash\n");
  // A list from an earlier boot, and no restore in this one.
  writeFileSync(
    join(home, "last-sessions.json"),
    JSON.stringify(list(1000, "s-a")),
  );
  const run = script("install.sh", [], over);
  expect(run.code).toBe(0);
  expect(run.out).toContain("have not been restored in this boot");
  expect(existsSync(join(home, "last-restore.json"))).toBe(false);

  // A restore in this boot that did not reach Herdr stays as it is.
  const failed = { bootTime: 2000, complete: false, herdr: false };
  writeFileSync(join(home, "last-restore.json"), JSON.stringify(failed));
  script("install.sh", [], over);
  expect(
    JSON.parse(readFileSync(join(home, "last-restore.json"), "utf8")),
  ).toEqual(failed);
});

test("a dry run shows what it would resume and reconnect, and changes nothing", () => {
  // The list from before the reboot: Alpha in t1, now a shell, and Beta still running.
  session("s-b", "Beta", "t2", root, ["claude"]);
  writeFileSync(
    join(fake, "get-t1.json"),
    JSON.stringify({
      foreground: { argv: ["-zsh"], cwd: root, pid: 1 },
      labels: { "herdr.space": "sp1", "herdr.tab": "tb-t1" },
      state: "live",
    }),
  );
  terminals(["t1", "t2"]);
  const transcript = join(claude, "projects", "p", "s-a.jsonl");
  writeFileSync(transcript, "{}\n");
  const recent = Date.now() / 1000 - 60;
  utimesSync(transcript, recent, recent);
  const base = {
    configDir: claude,
    configEnv: null,
    cwd: root,
    space: "sp1",
    spaceName: "Meridian Bank",
  };
  writeFileSync(
    join(home, "last-sessions.json"),
    JSON.stringify({
      bootTime: 1000,
      recordedAt: NOW,
      sessions: [
        {
          ...base,
          label: "Alpha",
          launch: ["claude", "--name", "Alpha"],
          sessionId: "s-a",
          tab: "tb-t1",
          terminal: "t1",
        },
        {
          ...base,
          label: "Beta",
          launch: ["claude"],
          sessionId: "s-b",
          tab: "tb-t2",
          terminal: "t2",
        },
      ],
    }),
  );

  const run = script("restore.sh", ["--dry-run"]);
  expect(run.code).toBe(0);
  expect(run.out).toContain("[Alpha] would resume in its terminal t1");
  expect(run.out).toContain("--name Alpha --resume s-a");
  expect(run.out).toContain(
    "env -u CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false ",
  );
  expect(run.out).toContain("[Beta] already running");
  expect(run.out).toContain(
    "would notify: Unlock the SSH agent so Herdr can reach builder.",
  );
  expect(run.out).toContain("[builder] would log in");
  expect(run.out).not.toContain("[archive]");
  expect(existsSync(join(fake, "calls.txt"))).toBe(false);
  expect(existsSync(join(home, "last-restore.json"))).toBe(false);
});

test("the installer writes both jobs and marks this boot restored, and the uninstaller removes them", () => {
  const agents = join(root, "LaunchAgents");
  const over = {
    COMMANDER_LOG_DIR: join(root, "logs"),
    COMMANDER_NO_LAUNCHCTL: "1",
    LAUNCH_AGENTS_DIR: agents,
  };
  executable(join(fake, "claude"), "#!/bin/bash\n");
  const run = script("install.sh", ["--interval", "120"], over);
  expect(run.code).toBe(0);
  const snapshotPlist = readFileSync(
    join(agents, "com.lekman.commander-snapshot.plist"),
    "utf8",
  );
  expect(snapshotPlist).toContain("<integer>120</integer>");
  expect(snapshotPlist).toContain("<string>snapshot.sh</string>");
  const restorePlist = readFileSync(
    join(agents, "com.lekman.commander-restore.plist"),
    "utf8",
  );
  expect(restorePlist).toContain("<string>restore.sh</string>");
  expect(restorePlist).not.toContain("StartInterval");
  expect(
    JSON.parse(readFileSync(join(home, "last-restore.json"), "utf8")),
  ).toMatchObject({
    bootTime: 2000,
    herdr: true,
  });
  expect(existsSync(join(home, "bin", "restore-run.sh"))).toBe(true);

  // The restore that loading the job starts finds this boot done.
  const atLoad = script("restore.sh", [], over);
  expect(atLoad.out).toContain("The restore for this boot has run");

  const removed = script("uninstall.sh", [], over);
  expect(removed.code).toBe(0);
  expect(existsSync(join(agents, "com.lekman.commander-restore.plist"))).toBe(
    false,
  );
  expect(existsSync(join(home, "bin", "restore-run.sh"))).toBe(false);
});

test("a restore types each launch line once, opens a tab for a busy terminal, and writes the result", () => {
  const shellIn = (t: string, tab: string) =>
    writeFileSync(
      join(fake, `get-${t}.json`),
      JSON.stringify({
        foreground: { argv: ["-zsh"], cwd: root, pid: 1 },
        labels: { "herdr.space": "sp1", "herdr.tab": tab },
        state: "live",
      }),
    );
  shellIn("t1", "tb-t1");
  // t3 runs an editor, so Gamma gets a new tab.
  writeFileSync(
    join(fake, "get-t3.json"),
    JSON.stringify({
      foreground: { argv: ["vim"], cwd: root, pid: 1 },
      labels: { "herdr.space": "sp1", "herdr.tab": "tb-t3" },
      state: "live",
    }),
  );
  terminals(["t1", "t3"]);
  // hc send leaves claude running in the terminal; herdr-app's new tab is t7, at a shell.
  executable(
    join(fake, "hc"),
    `#!/bin/bash
d="$(dirname "$0")"
case "$1" in
  ls) cat "$d/ls.json" ;;
  get) cat "$d/get-$2.json" 2>/dev/null || exit 1 ;;
  machine) if [ "$2" = ls ]; then cat "$d/machines.json"; else echo "$*" >>"$d/calls.txt"; fi ;;
  send) echo "send $2 $3" >>"$d/calls.txt"
    echo '{"foreground":{"argv":["claude"],"pid":1},"labels":{},"state":"live","status":{"app":"claude-code","state":"idle"}}' >"$d/get-$2.json" ;;
  *) echo "$*" >>"$d/calls.txt" ;;
esac
`,
  );
  executable(
    join(fake, "herdr-app"),
    `#!/bin/bash
d="$(dirname "$0")"
case "$1" in
  ls) echo '{"spaces":[{"id":"sp1","name":"Meridian Bank"}]}' ;;
  do) echo "app $2 $3" >>"$d/calls.txt"
    echo '{"terminals":[{"address":"t1","state":"live"},{"address":"t3","state":"live"},{"address":"t7","state":"live"}]}' >"$d/ls.json"
    echo '{"foreground":{"argv":["zsh"],"pid":1},"labels":{"herdr.space":"sp1"},"state":"live"}' >"$d/get-t7.json" ;;
esac
`,
  );
  executable(
    join(fake, "notify"),
    `#!/bin/bash\necho "$1" >>"${join(root, "notes.txt")}"\n`,
  );
  for (const id of ["s-a", "s-g"]) {
    const file = join(claude, "projects", "p", `${id}.jsonl`);
    writeFileSync(file, "{}\n");
  }
  const base = {
    configDir: claude,
    configEnv: null,
    cwd: root,
    space: "sp1",
    spaceName: "Meridian Bank",
  };
  writeFileSync(
    join(home, "last-sessions.json"),
    JSON.stringify({
      bootTime: 1000,
      recordedAt: NOW,
      sessions: [
        {
          ...base,
          label: "Alpha",
          launch: ["claude", "--name", "Alpha"],
          sessionId: "s-a",
          tab: "tb-t1",
          terminal: "t1",
        },
        {
          ...base,
          label: "Gamma",
          launch: ["claude"],
          sessionId: "s-g",
          tab: "tb-t3",
          tabName: "Ledger",
          terminal: "t3",
        },
      ],
    }),
  );

  const run = script("restore.sh", ["--key-wait", "0"], {
    COMMANDER_NOTIFY: join(fake, "notify"),
  });
  expect(run.code).toBe(0);
  const calls = readFileSync(join(fake, "calls.txt"), "utf8")
    .trim()
    .split("\n");
  const sends = calls.filter((c) => c.startsWith("send "));
  expect(sends).toHaveLength(2);
  expect(sends[0]).toStartWith("send t1 cd ");
  expect(sends[0]).toContain("--name Alpha --resume s-a");
  expect(sends[1]).toStartWith("send t7 ");
  expect(
    calls.some(
      (c) => c.startsWith("app tab.new") && c.includes('"name":"Ledger"'),
    ),
  ).toBe(true);
  expect(calls.some((c) => c.includes("machine login"))).toBe(false);

  const result = JSON.parse(
    readFileSync(join(home, "last-restore.json"), "utf8"),
  );
  expect(result).toMatchObject({ bootTime: 2000, complete: true, herdr: true });
  expect(result.sessions.map((s: { outcome: string }) => s.outcome)).toEqual([
    "restarted",
    "restarted",
  ]);
  expect(result.machines).toEqual([
    {
      detail: "no keys in the SSH agent",
      name: "builder",
      outcome: "not reconnected",
    },
  ]);
  expect(readFileSync(join(home, "last-restore.md"), "utf8")).toContain(
    "| Alpha | restarted | t1 |",
  );
  const notes = readFileSync(join(root, "notes.txt"), "utf8");
  expect(notes).toContain("Unlock the SSH agent so Herdr can reach builder.");
  expect(notes).toContain("Sessions: 2 restarted. Not reconnected: builder.");

  // A second run in the same boot does nothing.
  const again = script("restore.sh", ["--key-wait", "0"], {
    COMMANDER_NOTIFY: join(fake, "notify"),
  });
  expect(again.out).toContain("The restore for this boot has run");
  expect(
    readFileSync(join(fake, "calls.txt"), "utf8").trim().split("\n"),
  ).toHaveLength(calls.length);
}, 60_000);

test("the snapshot keeps its list when Herdr disappears after the probe", () => {
  const saved = JSON.stringify(list(2000, "s-a"));
  writeFileSync(join(home, "last-sessions.json"), saved);
  writeFileSync(
    join(home, "last-restore.json"),
    JSON.stringify({ bootTime: 2000, herdr: true }),
  );
  executable(
    join(fake, "hc"),
    `#!/bin/bash
[ -f "$COMMANDER_HOME/seen" ] && exit 1
touch "$COMMANDER_HOME/seen"
echo '{"terminals":[{"address":"t1"}]}'
`,
  );
  expect(script("snapshot.sh", []).code).toBe(1);
  expect(readFileSync(join(home, "last-sessions.json"), "utf8")).toBe(saved);
});

test("a lock awaiting its pid still belongs to the first run", () => {
  terminals([]);
  for (const name of ["snapshot", "restore"]) {
    const lock = join(home, name + ".lock");
    mkdirSync(lock);
    // Stop restore before any terminal work even if it takes the lock.
    writeFileSync(
      join(home, "last-restore.json"),
      JSON.stringify({ bootTime: 2000, herdr: true }),
    );
    const run = script(name + ".sh", []);
    expect(run.code).toBe(0);
    expect(existsSync(lock)).toBe(true);
    expect(existsSync(join(home, "last-sessions.json"))).toBe(false);
  }
});

test("a lock with no pid left by a run that died is taken over", () => {
  terminals([]);
  for (const name of ["snapshot", "restore"]) {
    const lock = join(home, name + ".lock");
    mkdirSync(lock);
    utimesSync(lock, 100, 100);
    writeFileSync(
      join(home, "last-restore.json"),
      JSON.stringify({ bootTime: 2000, herdr: true }),
    );
    script(name + ".sh", []);
    expect(existsSync(lock)).toBe(false);
  }
});
