/**
 * Open the monthly harness review, and an extra one when a new model lands.
 *
 * A launchd job runs `run` every morning. It does nothing on most days. It
 * opens a review on the first working day of a month that has none yet, and
 * on the first run after Claude Code lists a main model it did not list at
 * the last review. Opening a review means three things:
 *
 * - a review note in the vault, under Personal/Initiatives/ai-toolkit/reviews,
 *   with the month's numbers and the steps for the session that runs it;
 * - a task for the client named at install, so the planner schedules it;
 * - the state file, so the same review is not opened twice.
 *
 * The job counts only. It never starts a model and never reads a session,
 * a meeting or client content. The audit itself (`/doctor prompt-audit`)
 * runs in the session that picks the task up.
 *
 *   bun scripts/harness-review.ts run [--dry-run] [--force]
 *   bun scripts/harness-review.ts install --client <id> [--dry-run]
 *   bun scripts/harness-review.ts uninstall
 *
 * Install it from the main checkout, which always stays on main, because
 * the job runs this file from where it was installed.
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const LABEL = "com.lekman.harness-review";

/** What the job remembers between runs. */
export type State = {
  claudeCode: string;
  client: string;
  lastReview: string;
  models: string[];
};

/** Why a review opens today, or null when none does. */
export type Reason = { kind: "model"; models: string[] } | { kind: "monthly" };

/** The numbers a review note shows. */
export type Numbers = {
  alwaysLoaded: { chars: number; files: number };
  boosters: { file: string; count: number }[];
  claudeCode: { now: string; since: string[] };
  feedback: Record<string, number>;
  models: { added: string[]; main: string[] };
};

const pad = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM` of a date, in local time. */
export const monthOf = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** `YYYY-MM-DD` of a date, in local time. */
export const dayOf = (d: Date) => `${monthOf(d)}-${pad(d.getDate())}`;

/** The first Monday to Friday of the date's month. */
export function firstWorkingDay(d: Date): Date {
  const day = new Date(d.getFullYear(), d.getMonth(), 1);
  while (day.getDay() === 0 || day.getDay() === 6)
    day.setDate(day.getDate() + 1);
  return day;
}

/**
 * Decides whether a review opens today. A model that is new on the main list
 * wins over the monthly date, so its review names it.
 */
export function due(state: State, now: Date, models: string[]): null | Reason {
  const added = models.filter((m) => !state.models.includes(m));
  if (state.models.length > 0 && added.length > 0) {
    return { kind: "model", models: added };
  }
  if (state.lastReview >= monthOf(now)) return null;
  return dayOf(now) >= dayOf(firstWorkingDay(now)) ? { kind: "monthly" } : null;
}

/** The main models in a Claude Code model catalog file. */
export function mainModels(json: string): string[] {
  const parsed = JSON.parse(json) as {
    catalog?: { config?: { models?: { id: string; section?: string }[] } };
  };
  return (parsed.catalog?.config?.models ?? [])
    .filter((m) => m.section === "main")
    .map((m) => m.id);
}

/** Claude Code versions in its changelog, newest first. */
export function changelogVersions(changelog: string): string[] {
  return [...changelog.matchAll(/^## (\d+\.\d+\.\d+)\s*$/gm)].map((m) => m[1]!);
}

/** The versions newer than `since`, newest first. All of them when it is not listed. */
export function versionsSince(versions: string[], since: string): string[] {
  const at = versions.indexOf(since);
  return at === -1 ? versions : versions.slice(0, at);
}

/** Bold or bare capitals that add emphasis. WHEN, BEFORE and AFTER mark conditions and are not counted. */
export const countBoosters = (text: string) =>
  (text.match(/\b(NEVER|ALWAYS|MUST|CRITICAL|IMPORTANT)\b/g) ?? []).length;

/** Outcome counts from the skill-feedback log, for entries on or after `since`. */
export function feedbackCounts(
  log: string,
  since: string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const line of log.split("\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line) as { date?: string; outcome?: string };
      if (!entry.date || entry.date < since || !entry.outcome) continue;
      counts[entry.outcome] = (counts[entry.outcome] ?? 0) + 1;
    } catch {
      counts.unreadable = (counts.unreadable ?? 0) + 1;
    }
  }
  return counts;
}

/** The files `standards/CLAUDE.md` imports, relative to the repository. */
export function imports(claudeMd: string): string[] {
  return [...claudeMd.matchAll(/^@(\S+\.md)\s*$/gm)].map((m) =>
    join("standards", m[1]!).replace(/^standards\/\.\.\//, ""),
  );
}

/** The scope `/doctor prompt-audit` is given, as in the first review. */
export const AUDIT_SCOPE =
  "Scope: only the Claude Code configuration that loads into sessions in this project. That covers CLAUDE.md, CLAUDE.local.md and AGENTS.md in the project root and its ancestor and nested directories, and the instruction files they import; .claude/CLAUDE.md; ~/.claude/CLAUDE.md; and, under both .claude/ and ~/.claude/, rule files, skills, custom commands, subagent definitions and output styles. Also audit the skills, commands and subagents that installed plugins provide, but only report on them. Do not read settings files, .mcp.json or ~/.claude.json. Mark any edit to a file under ~/.claude as affecting all projects. The target model is the model this session is running on.";

/**
 * The note's file name. A model review is named after its models, so two
 * models get two notes, and a retry for the same model finds its own note.
 */
export const noteName = (reason: Reason, now: Date) =>
  reason.kind === "model" ? `model ${reason.models.join(" ")}` : monthOf(now);

/** The review note. */
export function renderNote(
  reason: Reason,
  numbers: Numbers,
  now: Date,
): string {
  const why =
    reason.kind === "model"
      ? `Claude Code lists a new main model: ${reason.models.join(", ")}. Run the audit on it.`
      : `The monthly review for ${monthOf(now)}.`;
  const feedback = Object.entries(numbers.feedback)
    .map(([k, v]) => `${v} ${k}`)
    .join(", ");
  const boosters = numbers.boosters
    .filter((b) => b.count > 0)
    .map((b) => `\`${b.file}\` ${b.count}`)
    .join(", ");
  const total = numbers.boosters.reduce((sum, b) => sum + b.count, 0);
  const since = numbers.claudeCode.since;
  return `---
type: review
initiative: harness-review
created: ${dayOf(now)}
reason: ${reason.kind}
---

# Harness Review ${reason.kind === "model" ? dayOf(now) : monthOf(now)}

${why} The plan is in [harness-review.md](../harness-review.md).

## Numbers

| Signal | Value |
| --- | --- |
| Main models | ${numbers.models.main.join(", ") || "not found"} |
| New main models | ${numbers.models.added.join(", ") || "none"} |
| Claude Code | ${numbers.claudeCode.now || "not found"} |
| Releases since the last review | ${since.length === 0 ? "none" : `${since.length} (${since.at(-1)} to ${since[0]})`} |
| Always-loaded text | ${numbers.alwaysLoaded.chars} characters in ${numbers.alwaysLoaded.files} files |
| Booster words | ${total}${boosters ? ` (${boosters})` : ""} |
| Skill outcomes this month | ${feedback || "none logged"} |

Corrections, Stop-hook returns, review load and cost per session are not
collected by the job yet.

## Steps

- [ ] Read the Claude Code changelog for the releases above, and the
      prompting guide for any new model.
- [ ] Run \`/doctor prompt-audit\` in ai-toolkit with the scope below.
- [ ] Run \`/skill-feedback:review\` for the skills that failed or were corrected.
- [ ] Propose at most three changes, each with its reason, and ask Tobias.
- [ ] One pull request per accepted change. Link them below and add a row to
      the Reviews table in the plan.

### Audit Scope

${AUDIT_SCOPE}

## Changes

None yet.
`;
}

// The system side: files, the task database and launchd.

/** The state folder, as an absolute path, so the job finds what install wrote. */
export const home = () =>
  resolve(
    process.env.HARNESS_REVIEW_HOME ??
      join(homedir(), ".config", "harness-review"),
  );
const statePath = () => join(home(), "state.json");
const repoRoot = () => dirname(import.meta.dir);

const read = (path: string) =>
  existsSync(path) ? readFileSync(path, "utf8") : "";

function loadState(): null | State {
  const text = read(statePath());
  return text ? (JSON.parse(text) as State) : null;
}

function saveState(state: State) {
  mkdirSync(home(), { recursive: true });
  writeFileSync(statePath(), `${JSON.stringify(state, null, 2)}\n`);
}

/** The main models from the newest Claude Code catalog in its cache. */
function currentModels(): string[] {
  const dir = join(homedir(), ".claude", "cache", "model-catalog");
  if (!existsSync(dir)) return [];
  let best: { at: number; models: string[] } = { at: 0, models: [] };
  for (const name of readdirSync(dir)) {
    if (!name.endsWith("-cc.json")) continue;
    try {
      const text = readFileSync(join(dir, name), "utf8");
      const at = (JSON.parse(text) as { fetchedAt?: number }).fetchedAt ?? 0;
      if (at > best.at) best = { at, models: mainModels(text) };
    } catch {
      // A catalog being rewritten is read again on the next run.
    }
  }
  return best.models;
}

const changelog = () =>
  read(join(homedir(), ".claude", "cache", "changelog.md"));

function vaultDir(): string {
  const config = read(join(homedir(), ".claude", "obsidian.json"));
  const vault = config
    ? (JSON.parse(config) as { vault?: string }).vault
    : undefined;
  if (!vault) throw new Error("no vault in ~/.claude/obsidian.json");
  return join(vault, "Personal", "Initiatives", "ai-toolkit", "reviews");
}

function collect(state: State, models: string[], now: Date): Numbers {
  const root = repoRoot();
  const files = [
    "CLAUDE.md",
    "standards/CLAUDE.md",
    ...imports(read(join(root, "standards", "CLAUDE.md"))),
    ...readdirSync(join(root, ".claude", "rules"))
      .filter((f) => f.endsWith(".md"))
      .map((f) => `.claude/rules/${f}`),
  ];
  const memory = join(
    homedir(),
    ".claude",
    "projects",
    root.replaceAll("/", "-"),
    "memory",
    "MEMORY.md",
  );
  const texts = files.map((f) => ({ file: f, text: read(join(root, f)) }));
  const memoryText = read(memory);
  const versions = changelogVersions(changelog());
  return {
    alwaysLoaded: {
      chars: texts.reduce((n, t) => n + t.text.length, 0) + memoryText.length,
      files: texts.filter((t) => t.text).length + (memoryText ? 1 : 0),
    },
    boosters: texts.map((t) => ({
      count: countBoosters(t.text),
      file: t.file,
    })),
    claudeCode: {
      now: versions[0] ?? "",
      since: versionsSince(versions, state.claudeCode),
    },
    feedback: feedbackCounts(
      read(join(homedir(), ".config", "skill-feedback", "log.jsonl")),
      `${monthOf(now)}-01`,
    ),
    models: {
      added: models.filter((m) => !state.models.includes(m)),
      main: models,
    },
  };
}

function addTask(
  client: string,
  title: string,
  summary: string,
  dryRun: boolean,
): boolean {
  const args = ["--json", "--by", "harness-review", "add", "--client", client];
  args.push("--title", title, "--summary", summary, "--effort", "S");
  if (dryRun) {
    console.log(`Would run: tasks ${args.join(" ")}`);
    return true;
  }
  const result = spawnSync("tasks", args, { encoding: "utf8" });
  if (result.status !== 0) {
    console.error(`tasks add failed: ${result.stderr.trim() || result.status}`);
    return false;
  }
  return true;
}

function run(dryRun: boolean, force: boolean) {
  const now = new Date();
  const models = currentModels();
  const version = changelogVersions(changelog())[0] ?? "";
  const saved = loadState();
  if (!saved && !dryRun)
    throw new Error("no state: run install --client <id> first");
  const state = saved ?? {
    claudeCode: version,
    client: "<client>",
    lastReview: "",
    models,
  };
  const reason = force ? { kind: "monthly" as const } : due(state, now, models);
  if (!reason) {
    // A catalog seen for the first time becomes the baseline new models are compared with.
    if (saved && saved.models.length === 0 && models.length > 0 && !dryRun) {
      saveState({ ...saved, models });
    }
    console.log(`${dayOf(now)} no review due`);
    return;
  }
  const name = noteName(reason, now);
  const note = join(vaultDir(), `${name}.md`);
  const body = renderNote(reason, collect(state, models, now), now);
  if (dryRun) {
    console.log(`Would write ${note}:\n${body}`);
  } else {
    mkdirSync(dirname(note), { recursive: true });
    // "wx" fails when the note exists, so a note someone has started is kept.
    try {
      writeFileSync(note, body, { flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  const title =
    reason.kind === "model"
      ? `Harness review for ${reason.models.join(", ")}`
      : `Harness review ${monthOf(now)}`;
  const summary = `Run the harness review in ai-toolkit. The note with the numbers and steps is Personal/Initiatives/ai-toolkit/reviews/${name}.md in the vault.`;
  if (!addTask(state.client, title, summary, dryRun)) return;
  if (dryRun) return;
  saveState({
    claudeCode: version,
    client: state.client,
    lastReview: monthOf(now),
    // A missing catalog keeps the last known models, so a later new one is still seen.
    models: models.length > 0 ? models : state.models,
  });
  console.log(`${dayOf(now)} opened ${name}`);
}

/** The launchd job: run every morning, and once at load. */
export function plist(
  command: string,
  log: string,
  path: string,
  stateDir: string,
): string {
  const xml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>${xml(command)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xml(path)}</string>
    <key>HARNESS_REVIEW_HOME</key>
    <string>${xml(stateDir)}</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>9</integer>
    <key>Minute</key>
    <integer>23</integer>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`;
}

const plistPath = () =>
  join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);

function install(client: string | undefined, dryRun: boolean) {
  if (!client) throw new Error("install needs --client <id>, the task client");
  const dirs: string[] = [];
  for (const name of ["bun", "tasks"]) {
    const found = spawnSync("/bin/sh", ["-c", `command -v ${name}`], {
      encoding: "utf8",
    }).stdout.trim();
    if (!found) throw new Error(`${name} is required on PATH`);
    if (!dirs.includes(dirname(found))) dirs.push(dirname(found));
  }
  const script = join(import.meta.dir, "harness-review.ts");
  const body = plist(
    `exec bun '${script.replace(/'/g, `'\\''`)}' run`,
    join(home(), "run.log"),
    [...dirs, "/usr/bin", "/bin"].join(":"),
    home(),
  );
  if (dryRun) {
    console.log(`Would write ${plistPath()}:\n${body}`);
    return;
  }
  // The first review after install is next month's: this month's was done by hand.
  const saved = loadState();
  saveState(
    saved
      ? { ...saved, client }
      : {
          claudeCode: changelogVersions(changelog())[0] ?? "",
          client,
          lastReview: monthOf(new Date()),
          models: currentModels(),
        },
  );
  mkdirSync(dirname(plistPath()), { recursive: true });
  writeFileSync(plistPath(), body);
  const domain = `gui/${process.getuid!()}`;
  spawnSync("launchctl", ["bootout", `${domain}/${LABEL}`]);
  const loaded = spawnSync("launchctl", ["bootstrap", domain, plistPath()], {
    encoding: "utf8",
  });
  if (loaded.status !== 0)
    throw new Error(`launchctl bootstrap failed: ${loaded.stderr.trim()}`);
  console.log(
    `Installed ${plistPath()}; it runs ${script} every morning at 09:23.`,
  );
}

function uninstall() {
  spawnSync("launchctl", ["bootout", `gui/${process.getuid!()}/${LABEL}`]);
  rmSync(plistPath(), { force: true });
  console.log(`Removed ${plistPath()}. The state in ${home()} is kept.`);
}

if (import.meta.main) {
  const [command, ...flags] = process.argv.slice(2);
  const dryRun = flags.includes("--dry-run");
  try {
    if (command === "run") run(dryRun, flags.includes("--force"));
    else if (command === "install") {
      const at = flags.indexOf("--client");
      install(at === -1 ? undefined : flags[at + 1], dryRun);
    } else if (command === "uninstall") uninstall();
    else {
      console.error(
        "usage: harness-review.ts run [--force] | install --client <id> | uninstall, with --dry-run",
      );
      process.exit(2);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
