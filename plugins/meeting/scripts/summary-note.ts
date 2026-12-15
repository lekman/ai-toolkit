/**
 * A meeting note written by script from Yogurt's own summary and the
 * meeting's metadata, with no model and without the transcript. Yogurt's
 * local model wrote the summary on this Mac, so a client whose meetings may
 * be read only by a local model gets its note without any other session.
 *
 * The note follows templates/meeting-note.md, as the notes skill writes it.
 * What only a reading of the transcript gives (times, quotes, mood) is left
 * out, and the note says so.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { localDay, type MeetingDetail } from "./yogurt.ts";

/** One action from the summary, with its owner when the summary names one. */
export interface Action {
  owner: null | string;
  text: string;
}

/** Yogurt's summary split into topics, decisions and actions. */
export interface SummaryParts {
  actions: Action[];
  decisions: string[];
  /** Each topic: its heading (null for text before the first heading) and its lines. */
  topics: { heading: null | string; lines: string[] }[];
}

/** One audio file as get_audio gives it. */
export interface AudioFile {
  path: string;
  track: string;
  who?: string;
}

const ACTIONS =
  /^(next steps?|action items?|actions?|to[- ]?dos?|follow[- ]?ups?|tasks?)\b/i;
const DECISIONS = /^(key )?decisions?\b/i;

/** The heading a line starts, as `## Next steps` or a line of bold text alone. */
function headingOf(line: string): null | string {
  const hash = line.match(/^\s*#{1,6}\s+(.+?)\s*#*\s*$/);
  if (hash) return hash[1]!.trim();
  const bold = line.match(/^\s*\*\*([^*]+?):?\*\*:?\s*$/);
  return bold ? bold[1]!.trim() : null;
}

const BULLET = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;

/** `**Owner:** text`, `**Owner**: text` or `**Owner** - text` gives the owner. */
function action(text: string, owner: null | string = null): Action {
  const m = text.match(/^\*\*([^*]+?):?\*\*\s*[:\-–—]?\s+(.+)$/);
  if (m && m[1]!.trim().length <= 60)
    return { owner: m[1]!.trim(), text: m[2]!.trim() };
  return { owner, text: text.trim() };
}

/** The items of a list: each top-level bullet with its sub-bullets joined on. */
function items(lines: string[]): { children: string[]; text: string }[] {
  const out: { children: string[]; text: string }[] = [];
  for (const line of lines) {
    const b = line.match(BULLET);
    if (!b) {
      if (line.trim() && out.length) out.at(-1)!.text += ` ${line.trim()}`;
      continue;
    }
    if (b[1]!.length === 0 || out.length === 0)
      out.push({ children: [], text: b[2]!.trim() });
    else out.at(-1)!.children.push(b[2]!.trim());
  }
  return out;
}

/**
 * Split the summary by its headings. A heading such as "Next steps" or
 * "Action items" holds the actions, and "Decisions" the decisions. Every
 * other section is a topic. An action list item that is only a bold name
 * with sub-items gives each sub-item that owner.
 */
export function parseSummary(summary: string): SummaryParts {
  const sections: { heading: null | string; lines: string[] }[] = [
    { heading: null, lines: [] },
  ];
  for (const line of summary.replace(/\r\n/g, "\n").split("\n")) {
    const heading = headingOf(line);
    if (heading) sections.push({ heading, lines: [] });
    else sections.at(-1)!.lines.push(line.replace(/\s+$/, ""));
  }
  const parts: SummaryParts = { actions: [], decisions: [], topics: [] };
  for (const s of sections) {
    const lines = trimBlank(s.lines);
    if (!s.heading && !lines.length) continue;
    if (s.heading && ACTIONS.test(s.heading)) {
      for (const item of items(lines)) {
        const label = item.text.match(/^\*\*([^*]+?):?\*\*:?$/);
        if (label && item.children.length)
          for (const child of item.children)
            parts.actions.push(action(child, label[1]!.trim()));
        else
          parts.actions.push(
            action(
              [item.text, ...item.children].join("; ").replace(/:;/g, ":"),
            ),
          );
      }
    } else if (s.heading && DECISIONS.test(s.heading)) {
      for (const item of items(lines))
        parts.decisions.push([item.text, ...item.children].join("; "));
    } else parts.topics.push({ heading: s.heading, lines });
  }
  return parts;
}

function trimBlank(lines: string[]): string[] {
  let a = 0;
  let b = lines.length;
  while (a < b && !lines[a]!.trim()) a++;
  while (b > a && !lines[b - 1]!.trim()) b--;
  return lines.slice(a, b);
}

/** A title made safe for a file name: `/ \ : * ? " < > |` removed. */
export const fileTitle = (title: string) =>
  title
    .replace(/[/\\:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim() || "Meeting";

/** Bold and other inline marks removed, for a task title. */
export const plain = (text: string) =>
  text
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();

export interface NoteOptions {
  /** The meeting's audio files from get_audio. */
  audio: AudioFile[];
  client: string;
  /** Attendee email domains to company names (meetings.domains). */
  domains: Record<string, string>;
  /** A task id per action, in order, or the reason none was added. */
  tasks?: ({ id: string } | { error: string })[];
  timeZone?: string;
  /** The day the note is written, YYYY-MM-DD. */
  today: string;
}

const yamlString = (s: string) => JSON.stringify(s);

function when(
  iso: string,
  timeZone: string | undefined,
  style: "long" | "short",
) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: style,
    timeZone,
    year: style === "long" ? "numeric" : undefined,
  });
}

/** HH:mm, and with `zone` the time zone's name, such as "09:31 Europe/London". */
function clockTime(iso: string, timeZone?: string, zone = false) {
  const time = new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
  const name = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone ? `${time} ${name}` : time;
}

/** Attendees grouped by company: the client their domain maps to, else the domain. */
function attendeeLines(
  m: MeetingDetail,
  domains: Record<string, string>,
): string[] {
  const byCompany = new Map<string, string[]>();
  const lower = new Map(
    Object.entries(domains).map(([k, v]) => [k.toLowerCase(), v]),
  );
  for (const a of m.attendees) {
    const domain = a.email?.split("@")[1]?.trim().toLowerCase();
    const company = domain
      ? (lower.get(domain) ?? domain)
      : "Company not given";
    const name = a.name?.trim() || a.email || "Name not given";
    byCompany.set(company, [...(byCompany.get(company) ?? []), name]);
  }
  if (!byCompany.size) return ["None listed in Yogurt."];
  return [...byCompany].map(
    ([company, names]) => `**${company}:** ${names.join(", ")}.`,
  );
}

const fileUrl = (path: string) =>
  `file://${path.split("/").map(encodeURIComponent).join("/")}`;

/** The note's body below the frontmatter: title, links, Shareable and Record. */
export function renderBody(
  m: MeetingDetail,
  parts: SummaryParts,
  opts: NoteOptions,
  title = true,
): string {
  const tz = opts.timeZone;
  const audio = opts.audio.length
    ? `Audio: ${opts.audio.map((a) => `[${a.track}](${fileUrl(a.path)})`).join(", ")} (kept by Yogurt)`
    : "No audio kept";
  const times = m.end
    ? `${clockTime(m.start, tz)} to ${clockTime(m.end, tz, true)}`
    : clockTime(m.start, tz, true);
  const out = [
    ...(title ? [`# ${m.title.trim()}, ${when(m.start, tz, "long")}`, ""] : []),
    `Transcript: kept in Yogurt, not exported · ${audio}`,
    "",
    `${times}${m.app ? `, ${m.app}` : ""}.`,
    "",
    "Written by script from Yogurt's own summary, which Yogurt wrote on this Mac. No model read the meeting, so this note has no transcript times, quotes or mood.",
    "",
    "## Shareable",
    "",
    "Ready to paste into Teams or email. No patient or personal data, no internal observations, no speaker the transcript does not make clear.",
    "",
    `Summary of ${m.title.trim()}, ${when(m.start, tz, "short")}.`,
    "",
    "### Attendees",
    "",
    ...attendeeLines(m, opts.domains),
    "",
    "### Summary",
    "",
  ];
  if (!parts.topics.length) out.push("None in Yogurt's summary.", "");
  for (const t of parts.topics) {
    if (t.heading) out.push(`#### ${t.heading}`, "");
    out.push(...t.lines, "");
  }
  out.push(
    "### Mood and Momentum",
    "",
    "Not assessed: no model read this meeting.",
    "",
    "### Decisions",
    "",
    ...(parts.decisions.length
      ? parts.decisions.map((d) => `- ${d}`)
      : ["None in Yogurt's summary."]),
    "",
    "### Actions",
    "",
    ...(parts.actions.length
      ? parts.actions.map(
          (a) => `- [ ] ${a.owner ?? "Owner not named"}: ${a.text}`,
        )
      : ["None in Yogurt's summary."]),
    "",
  );
  if (parts.actions.length) {
    out.push(
      "## Record",
      "",
      "Internal. From Yogurt's summary, which gives no transcript times.",
      "",
      "### Actions with Evidence",
      "",
    );
    parts.actions.forEach((a, i) => out.push(recordLine(a, opts.tasks?.[i])));
    out.push("");
  }
  return out.join("\n");
}

/** One action in the Record, with its task id or why it has none. */
export function recordLine(
  a: Action,
  task?: { error: string } | { id: string },
): string {
  const tail = !task
    ? ""
    : "id" in task
      ? ` Task ${task.id}.`
      : ` No task: ${task.error.replace(/[.\s]+$/, "")}.`;
  return `- ${a.owner ?? "Owner not named"}: ${a.text.replace(/[.\s]+$/, "")}.${tail}`;
}

/** The whole note: frontmatter and body. */
export function renderNote(
  m: MeetingDetail,
  parts: SummaryParts,
  opts: NoteOptions,
): string {
  return [
    "---",
    "type: meeting",
    `client: ${yamlString(opts.client)}`,
    "status: active",
    "stage: post-meeting",
    "tags: [meeting]",
    `created: ${yamlString(opts.today)}`,
    `date: ${yamlString(localDay(m.start, opts.timeZone))}`,
    "source: yogurt",
    `yogurt_id: ${yamlString(m.id)}`,
    "written_from: yogurt-summary",
    ...(parts.actions.length ? ["tasks: pending"] : []),
    "---",
    "",
    renderBody(m, parts, opts),
  ].join("\n");
}

/** The vault folder of a client: an existing Clients folder with that name in any case, or the name. */
export function clientDir(vault: string, client: string): string {
  const root = join(vault, "Clients");
  let name = client;
  try {
    name =
      readdirSync(root).find((d) => d.toLowerCase() === client.toLowerCase()) ??
      client;
  } catch {
    // No Clients folder yet: it is made with the note.
  }
  return join(root, name, "Meetings");
}

/**
 * The note at `path` with each action's Record line given its task id or
 * the reason it has none. Lines are matched after the Record's
 * "Actions with Evidence" heading, so the Shareable part is left as it is.
 */
export function withTasks(
  text: string,
  actions: Action[],
  tasks: ({ error: string } | { id: string })[],
): string {
  const at = text.lastIndexOf("Actions with Evidence\n");
  if (at < 0) return text;
  let tail = text.slice(at);
  actions.forEach((a, i) => {
    const task = tasks[i];
    if (task)
      tail = tail.replace(
        `${recordLine(a)}\n`,
        () => `${recordLine(a, task)}\n`,
      );
  });
  return text.slice(0, at) + tail;
}

/** Every heading one level deeper, so the body fits under a `##` heading. */
const deeper = (body: string) => body.replace(/^(#{1,5}) /gm, "#$1 ");

/** A note's whole frontmatter, without its `---` lines; empty when it has none. */
export function frontmatter(text: string): string {
  if (!text.startsWith("---\n")) return "";
  const end = text.indexOf("\n---", 3);
  return end < 0 ? "" : text.slice(4, end);
}

/** The meeting a note is for: the yogurt_id in its frontmatter. */
export const noteId = (text: string) =>
  frontmatter(text).match(/^yogurt_id:\s*"?([\w-]+)"?\s*$/m)?.[1];

/** Whether the note's actions are still being added as tasks, or were cut off doing so. */
export const tasksPending = (text: string) =>
  /^tasks: pending\s*$/m.test(frontmatter(text));

/** The frontmatter with `key: value` set, replacing the key's line when it has one. */
export function setField(text: string, key: string, value: string): string {
  const front = frontmatter(text);
  if (!text.startsWith("---\n")) return text;
  const line = new RegExp(`^${key}:.*$`, "m");
  const next = line.test(front)
    ? front.replace(line, () => `${key}: ${value}`)
    : `${front}\n${key}: ${value}`;
  return `---\n${next}${text.slice(4 + front.length)}`;
}

const idIn = noteId;

/** Where a note was written, and whether into a note that was there already. */
export interface Written {
  /** The note existed (prep notes) and got the call's notes added at the end. */
  appended: boolean;
  /** A note for this meeting was there already, so nothing was written. */
  existing: boolean;
  path: string;
}

/**
 * Write the note to `<dir>/<YYYY-MM-DD> <Title>.md`. A note for another
 * meeting with that name moves this one to `<… Title> <HHmm>.md`. A note
 * with no yogurt_id, such as prep notes, keeps everything it has and gets
 * the call's notes under `## Notes from the call`, with `stage:
 * post-meeting`, the meeting's yogurt_id and `written_from` set in its
 * frontmatter. A note with actions has `tasks: pending` until each action
 * has its task.
 */
export function writeNote(
  dir: string,
  m: MeetingDetail,
  parts: SummaryParts,
  opts: NoteOptions,
  write: (path: string, text: string) => void = (p, t) =>
    writeFileSync(p, t, "utf8"),
): Written {
  const day = localDay(m.start, opts.timeZone);
  let path = join(dir, `${day} ${fileTitle(m.title)}.md`);
  if (existsSync(path)) {
    const old = readFileSync(path, "utf8");
    const id = idIn(old);
    if (id === m.id) return { appended: false, existing: true, path };
    if (!id && old.startsWith("---\n")) {
      if (frontmatter(old)) {
        let text = old.replace(/\s+$/, "");
        for (const [key, value] of [
          ["stage", "post-meeting"],
          ["source", "yogurt"],
          ["yogurt_id", yamlString(m.id)],
          ["written_from", "yogurt-summary"],
          ...(parts.actions.length ? [["tasks", "pending"]] : []),
        ])
          text = setField(text, key!, value!);
        write(
          path,
          `${text}\n\n## Notes from the call\n\n${deeper(renderBody(m, parts, opts, false))}\n`,
        );
        return { appended: true, existing: false, path };
      }
    }
    const hhmm = clockTime(m.start, opts.timeZone).replace(":", "");
    path = join(dir, `${day} ${fileTitle(m.title)} ${hhmm}.md`);
    if (existsSync(path)) {
      if (idIn(readFileSync(path, "utf8")) === m.id)
        return { appended: false, existing: true, path };
      throw new Error(`${path} exists for another meeting`);
    }
  }
  write(path, renderNote(m, parts, opts));
  return { appended: false, existing: false, path };
}
