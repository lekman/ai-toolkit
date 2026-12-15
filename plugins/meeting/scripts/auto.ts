#!/usr/bin/env bun
/**
 * Start a meeting write-up on its own once Yogurt has written the meeting's
 * summary and the vault has no note for it yet.
 *
 *   bun auto.ts run [--dry-run] [--hours 48]
 *   bun auto.ts install [--interval 600] [--pin] [--dry-run]
 *   bun auto.ts uninstall [--dry-run]
 *
 * `run` is what the launchd job calls. It lists recent meetings through
 * yogurt.ts's client, skips any that is still recording, has a note in a
 * client's Meetings folder (a note whose frontmatter holds its yogurt_id),
 * or is in the done list. For each other meeting whose summary Yogurt has
 * written, it resolves the client as the notes skill does and hands the
 * meeting to a Claude session with `/meeting:notes <id> <client>`:
 *
 * - a client in meetings.local_only goes to a running claude-local session,
 *   and never to a hosted one. With none running, the meeting gets one line
 *   in the pending file and waits for the next run;
 * - any other client goes to the Herdr terminal named "meetings" on this
 *   Mac, which is started when it is missing;
 * - a meeting whose client cannot be resolved also waits in the pending
 *   file, because it could belong to a local-only client.
 *
 * It reads no transcript and prints nothing that was said: from Yogurt it
 * takes the meeting's metadata and only whether a summary exists. It holds
 * no secret. It writes its log, its state and the pending file to
 * ~/.claude/meeting (MEETING_AUTO_HOME overrides it).
 *
 * Yogurt offers no hook or event when a summary is written (its MCP server
 * has no such tool, and the app registers no URL scheme), so the job polls.
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import {
  fileMeeting,
  type Meeting,
  type MeetingDetail,
  Yogurt,
} from "./yogurt.ts";

export const LABEL = "com.lekman.meeting-auto";
export const SESSION_NAME = "Meetings";
export const TERMINAL_NAME = "meetings";

/** The parts of ~/.claude/obsidian.json this job reads. */
export interface VaultConfig {
  /** Calendar names that differ from the client's name, to the client. */
  calendars: Record<string, string>;
  /** The client names: obsidian.json's clients and the vault's Clients folders. */
  clients: string[];
  domains: Record<string, string>;
  /** Yogurt folder names that differ from the client's name, to the client. */
  folders: Record<string, string>;
  localOnly: string[];
  vault: string;
}

/** The client names and meeting rules in obsidian.json, and the vault's client folders. */
export function readVaultConfig(
  path = join(homedir(), ".claude", "obsidian.json"),
): VaultConfig {
  const raw = JSON.parse(readFileSync(path, "utf8")) as {
    clients?: Record<string, string | { name?: string }> | string[];
    meetings?: {
      calendars?: Record<string, string>;
      domains?: Record<string, string>;
      folders?: Record<string, string>;
      local_only?: string[];
    };
    vault?: string;
  };
  if (!raw.vault) throw new Error(`${path} names no vault`);
  const entries = Array.isArray(raw.clients)
    ? raw.clients
    : Object.values(raw.clients ?? {});
  let folders: string[] = [];
  try {
    folders = readdirSync(join(raw.vault, "Clients"), {
      withFileTypes: true,
    })
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name);
  } catch {
    // A vault with no Clients folder has only the clients obsidian.json names.
  }
  // One name per client: a vault folder that differs from a configured name only in case is the same client.
  const seen = new Set<string>();
  const clients = [
    ...entries.map((c) => (typeof c === "string" ? c : c?.name)),
    ...folders,
  ].filter((c): c is string => {
    if (!c || seen.has(c.toLowerCase())) return false;
    seen.add(c.toLowerCase());
    return true;
  });
  return {
    calendars: raw.meetings?.calendars ?? {},
    clients,
    domains: raw.meetings?.domains ?? {},
    folders: raw.meetings?.folders ?? {},
    localOnly: raw.meetings?.local_only ?? [],
    vault: raw.vault,
  };
}

/** What a meeting's metadata says about its client. */
export interface Resolution {
  /** The client, when every clue that names one names the same one. */
  client: null | string;
  /** Each clue that named a client, such as `calendar "Globex work" says Globex`. */
  reasons: string[];
}

/** A meeting as get_meeting gives it, with the fields the client is found from. */
export type MeetingMeta = Pick<Meeting, "attendees" | "folders" | "title"> &
  Partial<Pick<MeetingDetail, "calendar_event" | "suggested_folder">>;

const nameOf = (f: null | string | { name?: string } | undefined) =>
  (typeof f === "string" ? f : f?.name)?.trim() ?? "";

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The meeting's client, from its metadata only and never from what was
 * said. The clues, in order: the Yogurt folders it is in, the calendar its
 * event came from, the attendees' email domains, the folder Yogurt
 * suggests, and words in the title that name a client. A folder or a
 * calendar names a client by the client's own name or through
 * meetings.folders or meetings.calendars. When the clues name two clients,
 * the client is null and the reasons say which clue named which.
 */
export function resolveClient(
  meeting: MeetingMeta,
  config: Pick<VaultConfig, "calendars" | "clients" | "domains" | "folders">,
): Resolution {
  // The first spelling of a client is its name, so two spellings never become two clients.
  const byName = new Map<string, string>();
  for (const c of config.clients)
    if (!byName.has(c.toLowerCase())) byName.set(c.toLowerCase(), c);
  const lower = (map: Record<string, string>) =>
    new Map(
      Object.entries(map).map(([k, v]) => [
        k.trim().toLowerCase(),
        byName.get(v.trim().toLowerCase()) ?? v,
      ]),
    );
  const folders = lower(config.folders);
  const calendars = lower(config.calendars);
  const domains = lower(config.domains);
  const named = (name: string, aliases: Map<string, string>) =>
    aliases.get(name.toLowerCase()) ?? byName.get(name.toLowerCase());

  const clues: [string, string][] = [];
  for (const f of meeting.folders) {
    const name = nameOf(f);
    const client = name && named(name, folders);
    if (client) clues.push([`folder "${name}"`, client]);
  }
  const calendar = meeting.calendar_event?.calendar?.trim();
  const fromCalendar = calendar && named(calendar, calendars);
  if (fromCalendar) clues.push([`calendar "${calendar}"`, fromCalendar]);
  for (const a of meeting.attendees) {
    const domain = a.email?.split("@")[1]?.trim().toLowerCase();
    const client = domain && domains.get(domain);
    if (client) clues.push([`attendee domain ${domain}`, client]);
  }
  const suggested = nameOf(meeting.suggested_folder);
  const fromSuggested = suggested && named(suggested, folders);
  if (fromSuggested)
    clues.push([`suggested folder "${suggested}"`, fromSuggested]);
  const words = [
    ...config.clients.map(
      (c) => [c, byName.get(c.toLowerCase()) ?? c] as const,
    ),
    ...[...folders].map(([alias, c]) => [alias, c] as const),
  ];
  for (const [word, client] of words)
    if (
      new RegExp(
        `(^|[^\\p{L}\\p{N}])${escapeRegExp(word)}($|[^\\p{L}\\p{N}])`,
        "iu",
      ).test(meeting.title)
    )
      clues.push([`title word "${word}"`, client]);

  const reasons = [
    ...new Set(clues.map(([why, client]) => `${why} says ${client}`)),
  ];
  const clients = new Set(clues.map(([, client]) => client));
  return { client: clients.size === 1 ? [...clients][0]! : null, reasons };
}

/** The Yogurt folder a client's meetings are filed in: its alias in meetings.folders, or its name. */
export function folderFor(
  client: string,
  config: Pick<VaultConfig, "folders">,
): string {
  const alias = Object.entries(config.folders).find(
    ([, c]) => c.trim().toLowerCase() === client.toLowerCase(),
  );
  return alias ? alias[0] : client;
}

/** Whether a client's transcripts may be read only by a local model. */
export const isLocalOnly = (client: string, config: VaultConfig) =>
  config.localOnly.some((c) => c.toLowerCase() === client.toLowerCase());

/** Where a meeting goes, given what its metadata says about its client. */
export function route(found: Resolution, config: VaultConfig): Route {
  const client = found.client;
  if (!client)
    return {
      kind: "wait",
      reason:
        found.reasons.length > 0
          ? `its clues name different clients (${found.reasons.join("; ")}); file it in the right client's folder`
          : "no client found from its folders, calendar, attendee domains, suggested folder or title; file it in a folder named after the client",
    };
  return isLocalOnly(client, config)
    ? { client, kind: "local" }
    : { client, kind: "hosted" };
}

/**
 * The ids of the meetings that have a note in some client's Meetings folder.
 * A note names its meeting in its frontmatter as yogurt_id. Only the first
 * 30 lines of each note are read, and the Transcripts folder is not.
 */
export function notedIds(vault: string): Set<string> {
  const ids = new Set<string>();
  const clients = join(vault, "Clients");
  if (!existsSync(clients)) return ids;
  for (const client of readdirSync(clients)) {
    const folder = join(clients, client, "Meetings");
    let files: string[];
    try {
      files = readdirSync(folder).filter((f) => f.endsWith(".md"));
    } catch {
      continue;
    }
    for (const file of files) {
      let head: string;
      try {
        head = readFileSync(join(folder, file), "utf8")
          .split("\n", 30)
          .join("\n");
      } catch {
        continue;
      }
      const match = head.match(/^yogurt_id:\s*"?([\w-]+)"?\s*$/m);
      if (match) ids.add(match[1]!);
    }
  }
  return ids;
}

/** Whether a process's environment points Claude Code at a model on this Mac. */
export function localBaseUrl(psLine: string): boolean {
  return /(?:^|\s)ANTHROPIC_BASE_URL=https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/\S*)?(?=\s|$)/.test(
    psLine,
  );
}

/** A Claude Code terminal on this Mac: its address has no machine prefix. */
const isLocalClaude = (t: Terminal) =>
  !t.address.includes("/") && t.agent === "claude-code" && t.state === "live";

/** The order to try sessions in: free first, then busy, never one with a dialog open. */
const READY = ["idle", "done", "working"];
const byReadiness = (a: Terminal, b: Terminal) =>
  READY.indexOf(a.status ?? "") - READY.indexOf(b.status ?? "");

/** The claude-local sessions to try, given a test for each terminal. */
export function localSessions(
  terminals: Terminal[],
  isLocal: (t: Terminal) => boolean,
): Terminal[] {
  return terminals
    .filter(isLocalClaude)
    .filter((t) => READY.includes(t.status ?? ""))
    .filter(isLocal)
    .sort(byReadiness);
}

/** The "meetings" terminal on this Mac, if it is live. */
export const meetingsTerminal = (terminals: Terminal[]) =>
  terminals.find(
    (t) =>
      !t.address.includes("/") &&
      t.name === TERMINAL_NAME &&
      t.state === "live",
  );

/** The command a session gets for a meeting. */
export const notesCommand = (id: string, client: string) =>
  `/meeting:notes ${id} ${client}`;

/** The line the pending file gets for a meeting that waits. */
export function pendingLine(
  at: string,
  meeting: Pick<Meeting, "id" | "start">,
  client: null | string,
  reason: string,
): string {
  const day = meeting.start.slice(0, 10);
  const run = client
    ? `run \`${notesCommand(meeting.id, client)}\` in claude-local`
    : `run \`/meeting:notes ${meeting.id} <client>\``;
  return `- ${at} meeting ${meeting.id} of ${day}${client ? ` (${client})` : ""}: ${reason}; ${run}.`;
}

/** What one run needs from outside, so tests can replace it. */
export interface Deps {
  /** Put the meeting in this Yogurt folder, making the folder when it is missing. */
  file(id: string, folder: string): Promise<void>;
  /** `hc` with arguments; ok when it exited 0. */
  hc(args: string[]): { ok: boolean; stdout: string };
  /** Whether the Claude Code in this terminal runs on a local model. */
  isLocal(t: Terminal): boolean;
  listMeetings(): Promise<Meeting[]>;
  log(line: string): void;
  /**
   * One meeting by id with its calendar event, suggested folder and summary.
   * Only whether the summary exists is used; it is never logged or passed on.
   */
  meeting(id: string): Promise<MeetingDetail>;
  now(): Date;
  /** Wait between checks while a new session starts. */
  pause(ms: number): Promise<void>;
}

export interface Paths {
  pending: string;
  state: string;
}

/** The job's files: its log, its state and the pending file. */
export function paths(
  home = process.env.MEETING_AUTO_HOME ?? join(homedir(), ".claude", "meeting"),
) {
  return {
    home,
    log: join(home, "auto.log"),
    pending: join(home, "pending.md"),
    state: join(home, "auto-state.json"),
  };
}

/** The state the last run left, or an empty one. */
export function readState(path: string): State {
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<State>;
    return { done: raw.done ?? {}, pending: raw.pending ?? {} };
  } catch {
    return { done: {}, pending: {} };
  }
}

/** Done entries older than this are dropped, because a meeting that old is no longer looked at. */
const KEEP_DAYS = 30;

/**
 * Save the state. Done entries older than KEEP_DAYS are dropped. Waiting
 * entries stay until the meeting is sent, gets a note, or leaves Yogurt.
 */
export function writeState(path: string, state: State, now: Date): void {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
  const done = Object.fromEntries(
    Object.entries(state.done).filter(([, v]) => v.at >= cutoff),
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    `${JSON.stringify({ done, pending: state.pending }, null, 2)}\n`,
  );
}

function terminals(deps: Deps): Terminal[] {
  const r = deps.hc(["ls", "--json"]);
  if (!r.ok) throw new Error("hc ls failed; is Herdr running?");
  return (JSON.parse(r.stdout) as { terminals?: Terminal[] }).terminals ?? [];
}

/**
 * The "meetings" terminal, started when it is missing, once it can take a
 * message. Null when it is busy with a dialog or did not come up in time.
 */
async function meetingsSession(
  deps: Deps,
  vault: string,
): Promise<null | Terminal> {
  let t = meetingsTerminal(terminals(deps));
  if (!t) {
    const claude = `env -u CLAUDE_CODE_CHILD_SESSION CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false claude --name "${SESSION_NAME}" --remote-control "${SESSION_NAME}"`;
    const started = deps.hc([
      "run",
      "--bg",
      "--keep",
      "--no-parent",
      "--outlive-parent",
      "--no-notify",
      "--name",
      TERMINAL_NAME,
      "--label",
      `where=${SESSION_NAME} / ${SESSION_NAME}`,
      "--cwd",
      vault,
      "zsh",
      "-lc",
      claude,
    ]);
    if (!started.ok) {
      deps.log(`could not start the ${TERMINAL_NAME} terminal`);
      return null;
    }
    deps.log(`started the ${TERMINAL_NAME} terminal`);
  }
  // A new session takes a few seconds before it reads input.
  for (let i = 0; i < 30; i++) {
    t = meetingsTerminal(terminals(deps));
    if (t?.agent === "claude-code" && READY.includes(t.status ?? "")) return t;
    if (t?.status === "blocked") {
      deps.log(`${TERMINAL_NAME} has a dialog open; trying again next run`);
      return null;
    }
    await deps.pause(3000);
  }
  deps.log(`${TERMINAL_NAME} did not become ready; trying again next run`);
  return null;
}

/** File the meeting in its client's Yogurt folder, unless it is in it already. A failure is logged, and the run goes on. */
async function fileInto(
  deps: Deps,
  meeting: Pick<Meeting, "folders" | "id">,
  client: string,
  config: VaultConfig,
  options: RunOptions,
): Promise<void> {
  const folder = folderFor(client, config);
  if (
    meeting.folders.some(
      (f) => nameOf(f).toLowerCase() === folder.toLowerCase(),
    )
  )
    return;
  if (options.dryRun) {
    deps.log(
      `dry run: would file ${meeting.id} in the Yogurt folder "${folder}"`,
    );
    return;
  }
  try {
    await deps.file(meeting.id, folder);
    deps.log(`${meeting.id} filed in the Yogurt folder "${folder}"`);
  } catch (err) {
    deps.log(
      `${meeting.id}: filing in "${folder}" failed: ${(err as Error).message}`,
    );
  }
}

export interface RunOptions {
  dryRun?: boolean;
  /** How far back a meeting's end may be, in hours. */
  hours?: number;
}

/** One pass: find meetings that need a write-up and hand each to a session. */
export async function runOnce(
  deps: Deps,
  config: VaultConfig,
  files: Paths,
  options: RunOptions = {},
) {
  const now = deps.now();
  const at = now.toISOString().slice(0, 16) + "Z";
  const since = new Date(
    now.getTime() - (options.hours ?? 48) * 3_600_000,
  ).toISOString();
  const state = readState(files.state);
  const noted = notedIds(config.vault);
  const counts = { done: 0, sent: 0, waiting: 0 };
  // Each change is saved at once, so a later failure in the run cannot send a meeting twice.
  const save = () => {
    if (!options.dryRun) writeState(files.state, state, now);
  };

  const listed = await deps.listMeetings();
  const seen = new Set(listed.map((m) => m.id));
  // A waiting meeting older than the listed ones is read by id, so it is never lost.
  for (const id of Object.keys(state.pending).filter((id) => !seen.has(id))) {
    try {
      listed.push(await deps.meeting(id));
    } catch (err) {
      deps.log(
        `${id} could not be read (${(err as Error).message}); it keeps waiting`,
      );
    }
  }

  for (const m of listed) {
    if (m.recording || !m.end) continue;
    if (m.end < since && !state.pending[m.id]) continue;
    if (state.done[m.id]) continue;
    if (noted.has(m.id)) {
      if (state.pending[m.id]) {
        delete state.pending[m.id];
        save();
      }
      counts.done++;
      continue;
    }
    const detail = await deps.meeting(m.id);
    if (!detail.summary?.trim()) continue;

    const found = resolveClient(detail, config);
    const client = found.client;
    if (client) await fileInto(deps, detail, client, config, options);
    const where = route(found, config);
    let target: null | Terminal = null;
    let reason = "";
    if (where.kind === "wait") reason = where.reason;
    else if (where.kind === "local") {
      target = localSessions(terminals(deps), deps.isLocal)[0] ?? null;
      if (!target)
        reason = "local-only client and no claude-local session runs";
    } else if (options.dryRun) {
      target = meetingsTerminal(terminals(deps)) ?? {
        address: `(new ${TERMINAL_NAME})`,
      };
    } else {
      target = await meetingsSession(deps, config.vault);
      if (!target) continue;
    }

    if (!target) {
      counts.waiting++;
      if (state.pending[m.id]?.reason === reason) continue;
      deps.log(`${m.id} waits: ${reason}`);
      if (!options.dryRun) {
        appendFileSync(
          files.pending,
          `${pendingLine(at, m, client, reason)}\n`,
        );
        state.pending[m.id] = { at, reason };
        save();
      }
      continue;
    }

    const text = notesCommand(m.id, client!);
    if (options.dryRun) {
      deps.log(`dry run: would send "${text}" to ${target.address}`);
      counts.sent++;
      continue;
    }
    const sent = deps.hc(["send", target.address, text]);
    if (!sent.ok) {
      deps.log(
        `${m.id}: sending to ${target.address} failed; trying again next run`,
      );
      continue;
    }
    deps.log(`${m.id} (${client}) sent to ${target.address}`);
    state.done[m.id] = { at, client: client!, to: target.address };
    delete state.pending[m.id];
    save();
    counts.sent++;
  }
  save();
  return counts;
}

// Running on this Mac.

function hcCommand(args: string[]) {
  const r = spawnSync(process.env.HC ?? "hc", args, {
    encoding: "utf8",
    timeout: 60_000,
  });
  return { ok: r.status === 0, stdout: r.stdout ?? "" };
}

/** The processes under a pid, the pid included. */
function processTree(pid: number): number[] {
  const ps = spawnSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" });
  const children = new Map<number, number[]>();
  for (const line of (ps.stdout ?? "").split("\n")) {
    const [p, pp] = line.trim().split(/\s+/).map(Number);
    if (!p || pp === undefined) continue;
    children.set(pp, [...(children.get(pp) ?? []), p]);
  }
  const out: number[] = [];
  const queue = [pid];
  while (queue.length && out.length < 200) {
    const p = queue.shift()!;
    out.push(p);
    queue.push(...(children.get(p) ?? []));
  }
  return out;
}

/** Whether any process in the terminal runs Claude Code against a local model. */
function terminalIsLocal(t: Terminal): boolean {
  const got = hcCommand(["get", t.address, "--json"]);
  if (!got.ok) return false;
  const pid = (JSON.parse(got.stdout) as { pid?: number }).pid;
  if (!pid) return false;
  return processTree(pid).some((p) => {
    // `ps eww` adds the environment after the command; only one variable is matched.
    const ps = spawnSync("ps", ["eww", "-o", "command=", "-p", String(p)], {
      encoding: "utf8",
    });
    return /\bclaude\b/.test(ps.stdout ?? "") && localBaseUrl(ps.stdout ?? "");
  });
}

function liveDeps(logFile: string): { close(): void; deps: Deps } {
  let yogurt: undefined | Yogurt;
  const client = async () => {
    if (!yogurt) {
      yogurt = new Yogurt();
      await yogurt.start();
    }
    return yogurt;
  };
  return {
    close: () => yogurt?.close(),
    deps: {
      async file(id, folder) {
        await fileMeeting(await client(), id, folder);
      },
      hc: hcCommand,
      isLocal: terminalIsLocal,
      async meeting(id) {
        return (await client()).call<MeetingDetail>("get_meeting", { id });
      },
      async listMeetings() {
        return (await client()).call<Meeting[]>("list_meetings", {
          limit: 50,
        });
      },
      log(line) {
        mkdirSync(dirname(logFile), { recursive: true });
        appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
      },
      now: () => new Date(),
      pause: (ms) => new Promise((r) => setTimeout(r, ms)),
    },
  };
}

// The launchd job.

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The launchd job's plist: run the script every interval seconds. */
export function plist(options: {
  command: string;
  interval: number;
  log: string;
  path: string;
}): string {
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
    <string>${xml(options.command)}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xml(options.path)}</string>
  </dict>
  <key>StartInterval</key>
  <integer>${options.interval}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(options.log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(options.log)}</string>
</dict>
</plist>
`;
}

/** A value in single quotes for sh, with any single quote in it kept. */
export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * The shell command the job runs. Installed from the plugin cache, it runs
 * the newest installed version, so a plugin update needs no new install.
 * With --pin, or from a clone, it runs this file.
 */
export function jobCommand(script: string, pin: boolean): string {
  const cache = script.match(/^(.*\/plugins\/cache\/[^/]+\/meeting)\/[^/]+\//);
  if (pin || !cache) return `exec bun ${shellQuote(script)} run`;
  return `exec bun "$(ls -d ${shellQuote(cache[1]!)}/*/ | sort -V | tail -1)scripts/auto.ts" run`;
}

/** The folders of the programs the job needs, for launchd's bare PATH. */
function jobPath(): string {
  const dirs: string[] = [];
  for (const name of ["bun", "hc"]) {
    const which = spawnSync("/bin/sh", ["-c", `command -v ${name}`], {
      encoding: "utf8",
    });
    const found = which.stdout.trim();
    if (!found) throw new Error(`${name} is required on PATH`);
    if (!dirs.includes(dirname(found))) dirs.push(dirname(found));
  }
  return [...dirs, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");
}

const agentsDir = () =>
  process.env.LAUNCH_AGENTS_DIR ?? join(homedir(), "Library", "LaunchAgents");

function install(interval: number, pin: boolean, dryRun: boolean) {
  const file = join(agentsDir(), `${LABEL}.plist`);
  const body = plist({
    command: jobCommand(join(import.meta.dir, "auto.ts"), pin),
    interval,
    log: paths().log,
    path: jobPath(),
  });
  if (dryRun) {
    console.log(`Would write ${file}:\n${body}`);
    return;
  }
  mkdirSync(dirname(file), { recursive: true });
  // launchd does not make the log's folder, and fails the job when it is missing.
  mkdirSync(paths().home, { recursive: true });
  writeFileSync(file, body);
  if (process.env.MEETING_AUTO_NO_LAUNCHCTL) {
    console.log(
      `Wrote ${file}; MEETING_AUTO_NO_LAUNCHCTL is set, so it is not loaded.`,
    );
    return;
  }
  const domain = `gui/${process.getuid!()}`;
  spawnSync("launchctl", ["bootout", `${domain}/${LABEL}`]);
  const loaded = spawnSync("launchctl", ["bootstrap", domain, file], {
    encoding: "utf8",
  });
  if (loaded.status !== 0)
    throw new Error(`launchctl: ${loaded.stderr.trim()}`);
  console.log(
    `Loaded ${LABEL}: every ${interval}s. Log ${paths().log}, waiting meetings in ${paths().pending}.`,
  );
}

function uninstall(dryRun: boolean) {
  const file = join(agentsDir(), `${LABEL}.plist`);
  if (dryRun) {
    console.log(`Would unload ${LABEL} and remove ${file}`);
    return;
  }
  if (!process.env.MEETING_AUTO_NO_LAUNCHCTL)
    spawnSync("launchctl", ["bootout", `gui/${process.getuid!()}/${LABEL}`]);
  rmSync(file, { force: true });
  console.log(
    `Removed ${LABEL}. Kept the log, the done list and the pending file in ${paths().home}.`,
  );
}

if (import.meta.main) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean" },
      hours: { default: "48", type: "string" },
      interval: { default: "600", type: "string" },
      pin: { type: "boolean" },
    },
  });
  const dryRun = values["dry-run"] === true;
  try {
    switch (positionals[0]) {
      case "install":
        install(Number(values.interval), values.pin === true, dryRun);
        break;
      case "run": {
        const files = paths();
        const { close, deps } = liveDeps(files.log);
        const log = dryRun ? (line: string) => console.log(line) : deps.log;
        try {
          const counts = await runOnce(
            { ...deps, log },
            readVaultConfig(),
            files,
            { dryRun, hours: Number(values.hours) },
          );
          if (dryRun) console.log(JSON.stringify(counts));
        } catch (err) {
          log(`run failed: ${(err as Error).message}`);
          process.exitCode = 1;
        } finally {
          close();
        }
        break;
      }
      case "uninstall":
        uninstall(dryRun);
        break;
      default:
        console.error(
          "Usage: auto.ts run [--dry-run] [--hours 48] | install [--interval 600] [--pin] [--dry-run] | uninstall [--dry-run]",
        );
        process.exitCode = 2;
    }
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}
