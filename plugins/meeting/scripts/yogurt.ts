#!/usr/bin/env bun
/**
 * Read meetings from Yogurt through its MCP server and write one meeting's
 * transcript as Markdown.
 *
 *   bun yogurt.ts --list [--limit 5]
 *   bun yogurt.ts --meeting <id|latest> --out <file.md> [--client <name>]
 *   bun yogurt.ts --file <id> --folder <name>
 *
 * The transcript, the person's own notes and Yogurt's summary go only to the
 * --out file. Stdout carries metadata (id, title, times, attendees, speaker
 * names, line count, audio paths), so the calling session never sees what was
 * said unless it reads the file. That is what lets a hosted session export a
 * meeting whose note must be written by a local model.
 *
 * --file puts a meeting in a Yogurt folder and makes the folder first when it
 * does not exist. Yogurt refuses this unless changes are allowed in its
 * Settings.
 *
 * The server is the yogurt-mcp binary inside Yogurt.app. YOGURT_MCP names
 * another command, which the tests use for a fake server.
 */
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

export const DEFAULT_SERVER =
  "/Applications/Yogurt.app/Contents/Resources/bin/yogurt-mcp";

export interface Attendee {
  email: null | string;
  name: string;
}

/** One meeting as list_meetings gives it. */
export interface Meeting {
  app: null | string;
  attendees: Attendee[];
  end: null | string;
  folders: { id?: string; name: string }[] | string[];
  id: string;
  recording: boolean;
  start: string;
  title: string;
}

/** get_meeting adds the calendar event, the person's notes and the summary. */
export interface MeetingDetail extends Meeting {
  calendar_event: null | {
    calendar: string;
    end: string;
    start: string;
    title: string;
  };
  myNotes: null | string;
  /** The folder Yogurt suggests for the meeting, null when none. */
  suggested_folder?: null | string | { id?: string; name: string };
  summary: null | string;
}

/** One transcript line as get_transcript gives it with format "lines". */
export interface Line {
  end_ms: number;
  is_me: boolean;
  speaker: string;
  start_ms: number;
  text: string;
}

/** A minimal MCP client over stdio: one server process, calls in order. */
export class Yogurt {
  private next = 1;
  private readonly pending = new Map<
    number,
    { reject: (e: Error) => void; resolve: (v: unknown) => void }
  >();
  private readonly proc;
  /** Set once the server has failed or ended; every later request gets it. */
  private failure: Error | undefined;

  constructor(command = process.env.YOGURT_MCP ?? DEFAULT_SERVER) {
    const [bin, ...args] = command.split(" ");
    this.proc = spawn(bin!, args, { stdio: ["pipe", "pipe", "ignore"] });
    this.proc.on("error", (err) =>
      this.fail(new Error(`Yogurt's MCP server did not start: ${err.message}`)),
    );
    this.proc.on("exit", (code, signal) =>
      this.fail(
        new Error(
          `Yogurt's MCP server ended before it answered (${signal ?? `exit ${code}`})`,
        ),
      ),
    );
    this.proc.stdout!.on("close", () =>
      this.fail(new Error("Yogurt's MCP server closed its output")),
    );
    createInterface({ input: this.proc.stdout! }).on("line", (line) => {
      let msg: { error?: { message: string }; id?: number; result?: unknown };
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      const p = msg.id === undefined ? undefined : this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id!);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    });
  }

  private send(payload: object): void {
    this.proc.stdin!.write(
      `${JSON.stringify({ jsonrpc: "2.0", ...payload })}\n`,
    );
  }

  /** Reject every waiting request, and remember why for later ones. */
  private fail(err: Error): void {
    this.failure ??= err;
    for (const p of this.pending.values()) p.reject(this.failure);
    this.pending.clear();
  }

  private request(method: string, params: object): Promise<unknown> {
    if (this.failure) return Promise.reject(this.failure);
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { reject, resolve });
      this.send({ id, method, params });
    });
  }

  /** Run the MCP handshake. Call once before any tool. */
  async start(): Promise<void> {
    await this.request("initialize", {
      capabilities: {},
      clientInfo: { name: "meeting-plugin", version: "1" },
      protocolVersion: "2025-06-18",
    });
    this.send({ method: "notifications/initialized" });
  }

  /** Call a tool and parse its text answer as JSON when it is JSON. */
  async call<T>(name: string, args: object = {}): Promise<T> {
    const result = (await this.request("tools/call", {
      arguments: args,
      name,
    })) as { content?: { text?: string }[]; isError?: boolean };
    const text = (result.content ?? []).map((c) => c.text ?? "").join("");
    if (result.isError) throw new Error(`Yogurt ${name}: ${text}`);
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as T;
    }
  }

  /** End the server process. */
  close(): void {
    this.proc.stdin!.end();
    this.proc.kill();
  }
}

/** 125300 ms becomes "02:05"; an hour or more becomes "1:02:05". */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const hh = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return hh > 0 ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Minutes between two ISO times, or null while the meeting has no end. */
export function minutes(start: string, end: null | string): null | number {
  if (!end) return null;
  return Math.round((Date.parse(end) - Date.parse(start)) / 60_000);
}

/** The day an ISO time falls on, in this machine's time zone unless one is given. */
export function localDay(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleDateString("sv-SE", { timeZone });
}

/** The distinct speaker names, in the order they first speak. */
export function speakers(lines: Line[]): string[] {
  return [...new Set(lines.map((l) => l.speaker))];
}

/** The newest meeting for "latest", or the one with this id. */
export function pick(meetings: Meeting[], which: string): Meeting {
  const meeting =
    which === "latest" ? meetings[0] : meetings.find((m) => m.id === which);
  if (!meeting)
    throw new Error(
      which === "latest"
        ? "Yogurt has no meetings yet"
        : `No meeting with id ${which} in the newest 100`,
    );
  return meeting;
}

/** The metadata stdout may carry: nothing that was said or written. */
export function summarise(m: Meeting) {
  return {
    app: m.app,
    attendees: m.attendees,
    end: m.end,
    folders: m.folders.map((f) => (typeof f === "string" ? f : f.name)),
    id: m.id,
    minutes: minutes(m.start, m.end),
    recording: m.recording,
    start: m.start,
    title: m.title,
  };
}

/**
 * The transcript file: the meeting's details, the person's own notes,
 * Yogurt's summary, then the transcript. Consecutive lines from one speaker
 * join into one paragraph stamped with the time of its first line. Each
 * paragraph is one line, because Obsidian shows a break inside a paragraph.
 */
export function renderTranscript(
  m: MeetingDetail,
  lines: Line[],
  opts: { client?: string; timeZone?: string; today?: string } = {},
): string {
  const today = opts.today ?? new Date().toLocaleDateString("sv-SE");
  const out = [
    "---",
    "type: reference",
    // JSON strings are valid YAML double-quoted scalars, quotes escaped.
    ...(opts.client ? [`client: ${JSON.stringify(opts.client)}`] : []),
    "status: active",
    "tags: [meeting, transcript]",
    `created: ${today}`,
    `date: ${localDay(m.start, opts.timeZone)}`,
    "source: yogurt",
    `yogurt_id: ${JSON.stringify(m.id)}`,
    "---",
    "",
    `# Transcript: ${m.title}`,
    "",
    `Recorded ${m.start}${m.end ? ` to ${m.end}` : ""} with Yogurt${m.app ? `, from ${m.app}` : ""}.`,
    "",
  ];
  if (m.attendees.length) {
    const who = m.attendees.map((a) =>
      a.email ? `${a.name} <${a.email}>` : a.name,
    );
    out.push(`Invited: ${who.join(", ")}.`, "");
  }
  if (m.calendar_event)
    out.push(
      `Calendar event: ${m.calendar_event.title}, ${m.calendar_event.start} to ${m.calendar_event.end} (${m.calendar_event.calendar}).`,
      "",
    );
  if (m.myNotes?.trim()) out.push("## My Notes", "", m.myNotes.trim(), "");
  if (m.summary?.trim())
    out.push("## Yogurt's Summary", "", m.summary.trim(), "");
  out.push("## Transcript", "");
  let current: undefined | { speaker: string; stamp: string; text: string[] };
  const flush = () => {
    if (current)
      out.push(
        `**[${current.stamp}] ${current.speaker}:** ${current.text.join(" ")}`,
        "",
      );
  };
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (current && current.speaker === line.speaker) {
      current.text.push(text);
      continue;
    }
    flush();
    current = {
      speaker: line.speaker,
      stamp: clock(line.start_ms),
      text: [text],
    };
  }
  flush();
  return out.join("\n");
}

/** Write one meeting's transcript to `out`. Refuses to overwrite, or to export a meeting still recording. */
export async function exportMeeting(
  y: Yogurt,
  which: string,
  out: string,
  client?: string,
) {
  // An explicit id is read directly, so a meeting older than the newest 100
  // is found too.
  const id =
    which === "latest"
      ? pick(await y.call<Meeting[]>("list_meetings", { limit: 1 }), which).id
      : which;
  const detail = await y.call<MeetingDetail>("get_meeting", { id });
  const meeting = detail;
  if (meeting.recording)
    throw new Error(`Meeting "${meeting.title}" is still recording`);
  const lines = await y.call<Line[]>("get_transcript", {
    format: "lines",
    id: meeting.id,
  });
  if (!Array.isArray(lines) || lines.length === 0)
    throw new Error(`Meeting "${meeting.title}" has no transcript lines`);
  let audio: unknown = null;
  try {
    audio = await y.call("get_audio", { id: meeting.id });
  } catch {
    // A meeting kept without audio still exports; the note says so.
  }
  mkdirSync(dirname(out), { recursive: true });
  try {
    // "wx" creates the file and fails if it already exists, in one step.
    writeFileSync(out, renderTranscript(detail, lines, { client }), {
      encoding: "utf8",
      flag: "wx",
    });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST")
      throw new Error(`Refusing to overwrite ${out}`, { cause: err });
    throw err;
  }
  return {
    ...summarise(detail),
    audio,
    calendar_event: detail.calendar_event?.title ?? null,
    lines: lines.length,
    out,
    speakers: speakers(lines),
    suggested_folder:
      (detail as { suggested_folder?: unknown }).suggested_folder ?? null,
  };
}

/** Put a meeting in the folder with this name, making the folder when it is missing. */
export async function fileMeeting(y: Yogurt, id: string, folder: string) {
  const folders = await y.call<{ id: string; name: string }[]>("list_folders");
  let made = false;
  try {
    if (!folders.some((f) => f.name === folder)) {
      await y.call("create_folder", { name: folder });
      made = true;
    }
    await y.call("add_to_folder", { folder, id });
  } catch (err) {
    throw new Error(
      `${(err as Error).message}. Filing needs changes allowed in Yogurt's Settings.`,
      { cause: err },
    );
  }
  return { folder, id, made };
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      client: { type: "string" },
      file: { type: "string" },
      folder: { type: "string" },
      limit: { default: "5", type: "string" },
      list: { type: "boolean" },
      meeting: { type: "string" },
      out: { type: "string" },
    },
  });
  const y = new Yogurt();
  try {
    await y.start();
    let result: unknown;
    if (values.list) {
      const list = await y.call<Meeting[]>("list_meetings", {
        limit: Number(values.limit),
      });
      result = list.map(summarise);
    } else if (values.meeting && values.out) {
      result = await exportMeeting(
        y,
        values.meeting,
        values.out,
        values.client,
      );
    } else if (values.file && values.folder) {
      result = await fileMeeting(y, values.file, values.folder);
    } else {
      console.error(
        "Usage: yogurt.ts --list [--limit 5] | --meeting <id|latest> --out <file.md> [--client <name>] | --file <id> --folder <name>",
      );
      process.exitCode = 2;
    }
    if (result !== undefined) console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
  } finally {
    y.close();
  }
}
