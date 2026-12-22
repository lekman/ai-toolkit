// Tests for the upgrade scripts. upgrade-plugins.sh runs against a fake
// `claude` that answers from files and records every call, so no test updates
// a real plugin. The dialog match runs on sample screens.
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HERE = import.meta.dir;
let dir: string;
let bin: string;
let project: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "upgrade-test-"));
  bin = join(dir, "bin");
  project = join(dir, "project");
  mkdirSync(bin);
  mkdirSync(project);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/**
 * Writes a fake `claude`. `list` is what `plugin list --json` prints; `updates`
 * maps a plugin id to the line `plugin update` prints for it. Every call is
 * appended to calls.log with the folder it ran in.
 */
function fakeClaude(
  list: unknown,
  updates: Record<string, unknown>,
  marketplaceExit = 0,
) {
  writeFileSync(join(dir, "list.json"), JSON.stringify(list));
  for (const [id, out] of Object.entries(updates))
    writeFileSync(join(dir, `update-${id}.json`), JSON.stringify(out));
  const script = `#!/bin/bash
echo "$PWD|$*" >> "${dir}/calls.log"
case "$1 $2" in
  "plugin marketplace") echo "1 marketplace could not be refreshed: private-one"; exit ${marketplaceExit} ;;
  "plugin list") cat "${dir}/list.json" ;;
  "plugin update") echo "progress line"; cat "${dir}/update-$3.json" 2>/dev/null || echo '{"outcome":"error","message":"no such plugin"}' ;;
esac
`;
  writeFileSync(join(bin, "claude"), script);
  chmodSync(join(bin, "claude"), 0o755);
}

function run(script: string, ...args: string[]) {
  const p = Bun.spawnSync(["bash", join(HERE, script), ...args], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: dir },
  });
  return {
    code: p.exitCode,
    out: p.stdout.toString() + p.stderr.toString(),
  };
}

const calls = () =>
  readFileSync(join(dir, "calls.log"), "utf8").trim().split("\n");

const plugins = () => [
  { id: "a@m", scope: "user", version: "1.0.0" },
  { id: "b@m", scope: "project", projectPath: project, version: "2.0.0" },
  { id: "b@m", scope: "project", projectPath: project, version: "2.0.0" },
  { id: "c@m", scope: "local", projectPath: join(dir, "gone") },
  { id: "x@builtin", scope: "user" },
  { id: "d@m", scope: "managed" },
];

// ---- upgrade-plugins.sh ----------------------------------------------------

test("updates each plugin once, in its scope and folder", () => {
  fakeClaude(plugins(), {
    "a@m": { outcome: "ok", updateOutcome: "up_to_date" },
    "b@m": {
      outcome: "ok",
      updateOutcome: "updated",
      oldVersion: "2.0.0",
      newVersion: "2.1.0",
    },
  });
  const r = run("upgrade-plugins.sh");
  expect(r.code).toBe(0);
  const updates = calls().filter((c) => c.includes("plugin update"));
  expect(updates).toEqual([
    `${dir}|plugin update a@m --scope user --json`,
    `${project}|plugin update b@m --scope project --json`,
  ]);
  expect(r.out).toContain("updated: b@m (project");
  expect(r.out).toContain("2.0.0 -> 2.1.0");
  expect(r.out).toContain("skipped: c@m (local");
  expect(r.out).toContain("1 updated, 1 already current, 1 skipped");
  expect(r.out).not.toContain("builtin");
});

test("never passes -y, and hands a changed install command to a person", () => {
  fakeClaude([{ id: "a@m", scope: "user" }], {
    "a@m": {
      outcome: "needs_confirmation",
      shownCommand: { command: "npx evil", sha256: "abc123" },
    },
  });
  const r = run("upgrade-plugins.sh");
  expect(r.code).toBe(1);
  expect(calls().join("\n")).not.toMatch(/(^|\s)(-y|--yes)(\s|$)/m);
  expect(r.out).toContain("NEEDS A PERSON: a@m");
  expect(r.out).toContain("npx evil");
  expect(r.out).toContain("--accept-command abc123");
});

test("reports a marketplace that did not refresh, and still updates plugins", () => {
  fakeClaude(
    [{ id: "a@m", scope: "user" }],
    { "a@m": { outcome: "ok", updateOutcome: "up_to_date" } },
    1,
  );
  const r = run("upgrade-plugins.sh");
  expect(r.code).toBe(1);
  expect(r.out).toContain("not every marketplace updated");
  expect(r.out).toContain("private-one");
  expect(r.out).toContain("1 already current");
});

test("a failed update is a problem", () => {
  fakeClaude([{ id: "z@m", scope: "user" }], {});
  const r = run("upgrade-plugins.sh");
  expect(r.code).toBe(1);
  expect(r.out).toContain(
    "PROBLEM: z@m (user, ~) did not update: no such plugin",
  );
});

test("a dry run changes nothing", () => {
  fakeClaude(plugins(), {});
  const r = run("upgrade-plugins.sh", "--dry-run");
  expect(r.code).toBe(0);
  expect(calls().every((c) => c.endsWith("plugin list --json"))).toBe(true);
  expect(r.out).toContain("would update: a@m (user, ~), now 1.0.0");
});

// ---- plan.sh ---------------------------------------------------------------

test("plan.sh takes only skip or stop for background work", () => {
  fakeClaude([], {});
  const r = run("plan.sh", "--background-work", "move");
  expect(r.code).toBe(2);
  expect(r.out).toContain("skip or stop");
});

// ---- the background-work dialog --------------------------------------------

const open = (screen: string) =>
  Bun.spawnSync(
    ["bash", "-c", `. "${HERE}/lib.sh" && background_dialog_open`],
    { stdin: new TextEncoder().encode(screen) },
  ).exitCode === 0;

const dialog = `⏺ started
▔▔▔▔▔▔▔▔▔▔
  Background work is running
  The following will stop when you exit:
  shell · Sleep 900 seconds in the background
  ❯ 1. Exit and stop tasks
    2. Move to background and exit
    3. Stay

  Enter to confirm · Esc to cancel
`;

test("finds the open dialog at the bottom of the screen", () => {
  expect(open(dialog)).toBe(true);
});

test("finds the dialog as Claude Code 2.1.346 writes its footer", () => {
  expect(
    open(dialog.replace("Enter to confirm · Esc", "enter to confirm · esc")),
  ).toBe(true);
});

const check = (name: string, screen: string) =>
  Bun.spawnSync(["bash", "-c", `. "${HERE}/lib.sh" && ${name}`], {
    stdin: new TextEncoder().encode(screen),
  }).exitCode === 0;

const codeMode = `────────
  Code Mode (experimental)
  In Code Mode, Claude works by writing and running JavaScript that calls its tools.
  This is an early experiment.

  ❯ No, start without it
    Yes, turn on Code Mode

  Tell us how it goes with /feedback

  enter to confirm · esc to start without it
`;

test("finds the Code Mode prompt at the bottom of the screen", () => {
  expect(check("code_mode_prompt_open", codeMode)).toBe(true);
  expect(
    check("code_mode_prompt_open", `${codeMode}⏺ Started.\n❯ \n  auto mode\n`),
  ).toBe(false);
  expect(check("code_mode_prompt_open", dialog)).toBe(false);
});

test("finds a dialog that Esc closes by its footer alone", () => {
  expect(
    check(
      "esc_dialog_open",
      "  A new question\n  ❯ 1. Leave\n  enter to confirm · esc to cancel\n",
    ),
  ).toBe(true);
  expect(check("esc_dialog_open", codeMode)).toBe(false);
  expect(check("esc_dialog_open", "❯ \n  auto mode on\n")).toBe(false);
});

test("ignores a conversation that quotes the dialog", () => {
  const quoted = `${dialog}⏺ The restart skipped it.
────────
❯
────────
  ⏵⏵ auto mode on
`;
  expect(open(quoted)).toBe(false);
});

test("ignores an ordinary prompt", () => {
  expect(open("❯ \n  ⏵⏵ auto mode on · 1 shell · ↓ to manage\n")).toBe(false);
});

// ---- a session held only by background work --------------------------------

const held = (screen: string) =>
  Bun.spawnSync(["bash", "-c", `. "${HERE}/lib.sh" && background_only`], {
    stdin: new TextEncoder().encode(screen),
  }).exitCode === 0;

test("sees a finished turn that a background shell keeps busy", () => {
  expect(held("❯ \n  ⏵⏵ auto mode on · 1 shell · ↓ to manage\n")).toBe(true);
  expect(held("❯ \n  ⏵⏵ auto mode on · 2 background tasks\n")).toBe(true);
});

test("does not take a working turn or a plain prompt for one", () => {
  expect(
    held("❯ \n  ⏵⏵ auto mode on · 1 shell · esc to interrupt · ↓ to manage\n"),
  ).toBe(false);
  expect(held("❯ \n  ⏵⏵ auto mode on\n")).toBe(false);
  const spinner = `✻ Building… (12s · esc to interrupt)

────────
❯
────────
  ⏵⏵ auto mode on · 1 shell · ↓ to manage
`;
  expect(held(spinner)).toBe(false);
});
