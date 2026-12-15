#!/usr/bin/env bun
/**
 * Start a meeting write-up on its own once Yogurt has written the meeting's
 * summary and the vault has no note for it yet.
 *
 *   bun auto.ts run [--dry-run] [--hours 48]
 *   bun auto.ts install [--interval 600] [--pin] [--dry-run]
 *   bun auto.ts uninstall [--dry-run]
 *
 *   bun auto.ts write <id> [--client <name>] [--dry-run]
 *
 * `run` is what the launchd job calls. It lists recent meetings through
 * yogurt.ts's client, skips any that is still recording, has a note in a
 * client's Meetings folder (a note whose frontmatter holds its yogurt_id),
 * or is in the done list. For each other meeting whose summary Yogurt has
 * written, it resolves the client from the meeting's metadata:
 *
 * - a client in meetings.local_only gets its note written by this script,
 *   with no model, from Yogurt's own summary and the meeting's metadata
 *   (summary-note.ts). Yogurt's local model wrote that summary on this Mac.
 *   Each action in it becomes a task for the client through the `tasks`
 *   command. When Yogurt has written no summary an hour after the meeting
 *   ended, the meeting gets one line in the pending file;
 * - any other client goes to the Herdr terminal named "meetings" on this
 *   Mac, which is started when it is missing, as `/meeting:notes <id> <client>`;
 * - a meeting whose client cannot be resolved waits in the pending file,
 *   because it could belong to a local-only client.
 *
 * `write` does the first for one meeting, whatever its client.
 *
 * It never reads a transcript. A hosted client's summary is only checked
 * for being there; a local-only client's summary goes only into the vault
 * note, and its actions into the task database. Nothing that was said is
 * printed or logged. It holds no secret. It writes its log, its state and
 * the pending file to ~/.claude/meeting (MEETING_AUTO_HOME overrides it).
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
import { dirname, join, relative } from "node:path";
import { parseArgs } from "node:util";

import {
  type AudioFile,
  clientDir,
  noteId,
  type NoteOptions,
  parseSummary,
  plain,
  recordLine,
  setField,
  tasksPending,
  withTasks,
  writeNote,
} from "./summary-note.ts";
import {
  fileMeeting,
  localDay,
  type Meeting,
  type MeetingDetail,
  Yogurt,
} from "./yogurt.ts";

export const LABEL = "com.lekman.meeting-auto";
export const SESSION_NAME = "Meetings";
export const TERMINAL_NAME = "meetings";

/** What the job remembers between runs. */
export interface State {
  /** Meetings handed to a session or written up, by id: when, and to which terminal or note. */
  done: Record<string, { at: string; client: string; to: string }>;
  /** Meetings waiting in the pending file, by id, with the reason given there. */
  pending: Record<string, { at: string; reason: string }>;
}

/** One terminal as `hc ls --json` lists it. */
export interface Terminal {
  address: string;
  agent?: string;
  name?: string;
  state?: string;
  status?: string;
}

/** Where a meeting goes, or why it waits. */
export type Route =
  | { client: string; kind: "hosted" }
  | { client: string; kind: "local" }
  | { kind: "wait"; reason: string };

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
 * A note names its meeting in its frontmatter as yogurt_id. A note whose
 * actions are still waiting for their tasks (`tasks: pending`) does not
 * count, so the next run finishes it. The Transcripts folder is not read.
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
      let text: string;
      try {
        text = readFileSync(join(folder, file), "utf8");
      } catch {
        continue;
      }
      const id = noteId(text);
      if (id && !tasksPending(text)) ids.add(id);
    }
  }
  return ids;
}

/** The statuses in which a session takes a message: never one with a dialog open. */
const READY = ["idle", "done", "working"];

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

/** One task for a client, as the `tasks` command adds it. */
export interface NewTask {
  client: string;
  summary: string;
  title: string;
}

/** Remove a meeting's lines from the pending file, once it no longer waits. */
export function clearPending(path: string, id: string): void {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return;
  }
  const kept = text
    .split("\n")
    .filter((line) => !line.includes(` meeting ${id} `));
  writeFileSync(path, kept.join("\n"));
}

/** What one run needs from outside, so tests can replace it. */
export interface Deps {
  /** Add a task for the client in the task database; its id. */
  addTask(task: NewTask): Promise<string>;
  /** The meeting's audio files, as get_audio gives them. */
  audio(id: string): Promise<AudioFile[]>;
  /** Put the meeting in this Yogurt folder, making the folder when it is missing. */
  file(id: string, folder: string): Promise<void>;
  /** `hc` with arguments; ok when it exited 0. */
  hc(args: string[]): { ok: boolean; stdout: string };
  listMeetings(): Promise<Meeting[]>;
  log(line: string): void;
  /**
   * One meeting by id with its calendar event, suggested folder and summary.
   * A summary goes only into a local-only client's note; it is never logged.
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

/** How long after a meeting ends a local-only client waits for Yogurt's summary before it is listed as waiting. */
export const SUMMARY_GRACE_MS = 3_600_000;

/** The `--by` name the job's task writes are recorded under. */
export const TASKS_BY = "meeting-auto";

/** What writing a note from Yogurt's summary did. */
export interface FromSummary {
  /** A note for the meeting was there already, so nothing was written or added. */
  existing: boolean;
  /** The actions that got no task, with why. */
  failed: number;
  path: string;
  tasks: number;
}

/**
 * Write the meeting's note from Yogurt's summary into the client's Meetings
 * folder, then add each action as a task for the client and put the task ids
 * in the note's Record. A task that cannot be added is named in the note and
 * the log; the note stays.
 */
export async function writeFromSummary(
  deps: Pick<Deps, "addTask" | "audio" | "log" | "now">,
  detail: MeetingDetail,
  client: string,
  config: VaultConfig,
  options: { dryRun?: boolean; timeZone?: string } = {},
): Promise<FromSummary> {
  const parts = parseSummary(detail.summary ?? "");
  const dir = clientDir(config.vault, client);
  let audio: AudioFile[] = [];
  try {
    audio = await deps.audio(detail.id);
  } catch {
    // A meeting kept without audio still gets its note; the note says so.
  }
  const opts: NoteOptions = {
    audio,
    client,
    domains: config.domains,
    timeZone: options.timeZone,
    today: localDay(deps.now().toISOString(), options.timeZone),
  };
  if (options.dryRun) {
    const w = writeNote(dir, detail, parts, opts, () => {});
    return {
      existing: w.existing,
      failed: 0,
      path: w.path,
      tasks: w.existing ? 0 : parts.actions.length,
    };
  }
  mkdirSync(dir, { recursive: true });
  const written = writeNote(dir, detail, parts, opts);
  const path = written.path;
  if (written.existing && !tasksPending(readFileSync(path, "utf8")))
    return { existing: true, failed: 0, path, tasks: 0 };
  const note = relative(config.vault, path);
  const day = localDay(detail.start, options.timeZone);
  // Each task id goes into the note as soon as the task exists, so a run
  // that is cut off resumes with the actions whose Record line has none.
  const record = (text: string) =>
    text.slice(text.lastIndexOf("Actions with Evidence\n"));
  let added = 0;
  const failures: string[] = [];
  for (const a of parts.actions) {
    if (!record(readFileSync(path, "utf8")).includes(`${recordLine(a)}\n`))
      continue;
    let task: { error: string } | { id: string };
    try {
      task = {
        id: await deps.addTask({
          client,
          summary: `Owner: ${a.owner ?? "not named"}. From the meeting "${detail.title.trim()}" on ${day}; note ${note}.`,
          title: plain(a.text).slice(0, 120),
        }),
      };
      added++;
    } catch (err) {
      task = { error: (err as Error).message };
      failures.push(task.error);
    }
    writeFileSync(path, withTasks(readFileSync(path, "utf8"), [a], [task]));
  }
  writeFileSync(path, setField(readFileSync(path, "utf8"), "tasks", "added"));
  if (failures.length)
    deps.log(
      `${detail.id}: ${failures.length} of ${failures.length + added} actions got no task (${failures[0]})`,
    );
  return { existing: false, failed: failures.length, path, tasks: added };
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
  const counts = { done: 0, sent: 0, waiting: 0, written: 0 };
  // Each change is saved at once, so a later failure in the run cannot send a meeting twice.
  const save = () => {
    if (!options.dryRun) writeState(files.state, state, now);
  };

  // A meeting that no longer waits leaves the state and the pending file.
  const unwait = (id: string) => {
    if (!state.pending[id]) return;
    delete state.pending[id];
    if (!options.dryRun) clearPending(files.pending, id);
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
        unwait(m.id);
        save();
      }
      counts.done++;
      continue;
    }
    const detail = await deps.meeting(m.id);
    const found = resolveClient(detail, config);
    const client = found.client;
    const where = route(found, config);
    let target: null | Terminal = null;
    let reason = "";
    if (!detail.summary?.trim()) {
      // A local-only client's note needs Yogurt's summary, so a long wait for one is listed.
      if (
        where.kind !== "local" ||
        Date.parse(m.end) > now.getTime() - SUMMARY_GRACE_MS
      )
        continue;
      reason =
        "Yogurt has written no summary, so the next run writes the note once it has one";
    }
    if (client) await fileInto(deps, detail, client, config, options);
    if (reason) {
      // Waits below.
    } else if (where.kind === "wait") reason = where.reason;
    else if (where.kind === "local") {
      if (options.dryRun) {
        const r = await writeFromSummary(deps, detail, where.client, config, {
          dryRun: true,
        });
        deps.log(
          `dry run: would write ${relative(config.vault, r.path)} with ${r.tasks} actions as tasks`,
        );
        counts.written++;
        continue;
      }
      try {
        const r = await writeFromSummary(deps, detail, where.client, config);
        const note = relative(config.vault, r.path);
        deps.log(
          r.existing
            ? `${m.id} (${where.client}) has a note already: ${note}`
            : `${m.id} (${where.client}) written from Yogurt's summary to ${note}, ${r.tasks} tasks added${r.failed ? `, ${r.failed} failed` : ""}`,
        );
        state.done[m.id] = { at, client: where.client, to: note };
        unwait(m.id);
        save();
        counts.written++;
        continue;
      } catch (err) {
        reason = `writing the note failed: ${(err as Error).message}`;
      }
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
    unwait(m.id);
    save();
    counts.sent++;
  }
  save();
  return counts;
}

/**
 * Write one meeting's note from Yogurt's summary, for any client: the one
 * given, or the one its metadata names. The meeting is filed in the
 * client's Yogurt folder first. Prints only the note's path and counts.
 */
export async function writeOne(
  deps: Deps,
  config: VaultConfig,
  id: string,
  options: { client?: string; dryRun?: boolean } = {},
) {
  const detail = await deps.meeting(id);
  if (detail.recording) throw new Error(`meeting ${id} is still recording`);
  if (!detail.summary?.trim())
    throw new Error(`Yogurt has written no summary for meeting ${id}`);
  const found = resolveClient(detail, config);
  const client = options.client ?? found.client;
  if (!client)
    throw new Error(
      found.reasons.length
        ? `its clues name different clients (${found.reasons.join("; ")}); pass --client`
        : "no client found from its metadata; pass --client",
    );
  await fileInto(deps, detail, client, config, options);
  const r = await writeFromSummary(deps, detail, client, config, options);
  return { client, ...r, path: relative(config.vault, r.path) };
}

// Running on this Mac.

function hcCommand(args: string[]) {
  const r = spawnSync(process.env.HC ?? "hc", args, {
    encoding: "utf8",
    timeout: 60_000,
  });
  return { ok: r.status === 0, stdout: r.stdout ?? "" };
}

/** The tasks plugin's command: TASKS_CLI, the launcher in ~/.local/bin, or `tasks` on the path. */
function tasksCli(): string {
  if (process.env.TASKS_CLI) return process.env.TASKS_CLI;
  const launcher = join(homedir(), ".local", "bin", "tasks");
  return existsSync(launcher) ? launcher : "tasks";
}

/** The tasks command's exit codes, as its README lists them. */
const TASKS_EXIT: Record<number, string> = {
  1: "the task database refused it",
  2: "the tasks command was called wrongly",
  3: "the tasks command has no address or token",
  4: "the task database could not be reached",
};

/** Run the tasks command with --json; its answer, or the last line it printed on failure. */
function tasksJson(args: string[]): unknown {
  const r = spawnSync(tasksCli(), ["--json", "--by", TASKS_BY, ...args], {
    encoding: "utf8",
    timeout: 60_000,
  });
  if (r.status !== 0) {
    // A fixed reason per exit code: the command's own output can repeat the task's text.
    const why =
      r.error || r.status === null
        ? "the tasks command did not run"
        : (TASKS_EXIT[r.status] ?? `the tasks command exited ${r.status}`);
    throw new Error(`tasks ${args[0]}: ${why}`);
  }
  return JSON.parse(r.stdout);
}

/** The task database's id for a client, matched by name or id in any case. */
export function taskClientId(
  client: string,
  clients: { id: string; name: string }[],
): string {
  const lower = client.toLowerCase();
  const found = clients.find(
    (c) => c.name.toLowerCase() === lower || c.id.toLowerCase() === lower,
  );
  if (!found) throw new Error(`the task database has no client "${client}"`);
  return found.id;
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
  let clients: undefined | { id: string; name: string }[];
  return {
    close: () => yogurt?.close(),
    deps: {
      async addTask(task) {
        clients ??= tasksJson(["clients"]) as { id: string; name: string }[];
        const added = tasksJson([
          "add",
          "--client",
          taskClientId(task.client, clients),
          "--title",
          task.title,
          "--summary",
          task.summary,
        ]) as { id: string };
        return added.id;
      },
      async audio(id) {
        const got = await (
          await client()
        ).call<{ files?: AudioFile[] }>("get_audio", { id });
        return got.files ?? [];
      },
      async file(id, folder) {
        await fileMeeting(await client(), id, folder);
      },
      hc: hcCommand,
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
      client: { type: "string" },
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
      case "write": {
        if (!positionals[1]) throw new Error("write needs a meeting id");
        const { close, deps } = liveDeps(paths().log);
        try {
          const out = await writeOne(deps, readVaultConfig(), positionals[1], {
            client: values.client,
            dryRun,
          });
          console.log(JSON.stringify(out));
        } finally {
          close();
        }
        break;
      }
      default:
        console.error(
          "Usage: auto.ts run [--dry-run] [--hours 48] | write <id> [--client <name>] [--dry-run] | install [--interval 600] [--pin] [--dry-run] | uninstall [--dry-run]",
        );
        process.exitCode = 2;
    }
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  }
}
