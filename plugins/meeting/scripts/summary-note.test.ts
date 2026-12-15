import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { MeetingDetail } from "./yogurt";

import {
  fileTitle,
  noteId,
  type NoteOptions,
  parseSummary,
  plain,
  renderNote,
  setField,
  tasksPending,
  withTasks,
  writeNote,
} from "./summary-note";

const TZ = "Europe/London";

const meeting = (over: Partial<MeetingDetail> = {}): MeetingDetail => ({
  app: "Teams",
  attendees: [
    { email: "dana@acme.example", name: "Dana Reyes" },
    { email: "lee@globex.example", name: "Lee Park" },
    { email: null, name: "Sam" },
  ],
  calendar_event: null,
  end: "2026-12-15T09:38:00Z",
  folders: [],
  id: "m-1",
  myNotes: null,
  recording: false,
  start: "2026-12-15T09:31:00Z",
  summary: null,
  title: "Weekly standup ",
  ...over,
});

const opts = (over: Partial<NoteOptions> = {}): NoteOptions => ({
  audio: [
    { path: "/Users/u/Library/Yogurt/a b/me.m4a", track: "me" },
    { path: "/Users/u/Library/Yogurt/a b/them.m4a", track: "them" },
  ],
  client: "Acme",
  domains: { "acme.example": "Acme" },
  timeZone: TZ,
  today: "2026-12-15",
  ...over,
});

const SUMMARY = [
  "## Release plan",
  "- The release moves to **Friday**.",
  "- QA signs off first.",
  "",
  "## Decisions",
  "- Ship on Friday.",
  "",
  "## Next steps",
  "- **Dana:** send the test report.",
  "- Book the review",
  "  - with the whole team",
].join("\n");

test("the summary's topics, decisions and actions are told apart by their headings", () => {
  const parts = parseSummary(SUMMARY);
  expect(parts.topics).toEqual([
    {
      heading: "Release plan",
      lines: ["- The release moves to **Friday**.", "- QA signs off first."],
    },
  ]);
  expect(parts.decisions).toEqual(["Ship on Friday."]);
  expect(parts.actions).toEqual([
    { owner: "Dana", text: "send the test report." },
    { owner: null, text: "Book the review; with the whole team" },
  ]);
});

test("action lists under other headings, bold headings and owner groups are read too", () => {
  const parts = parseSummary(
    [
      "Opening line.",
      "**Action items:**",
      "1. **Lee** - draft the plan",
      "- [ ] **Sam**: check the logs",
      "- **Tobias**",
      "  - write the memo",
      "  - call the vendor",
    ].join("\n"),
  );
  expect(parts.topics).toEqual([{ heading: null, lines: ["Opening line."] }]);
  expect(parts.actions).toEqual([
    { owner: "Lee", text: "draft the plan" },
    { owner: "Sam", text: "check the logs" },
    { owner: "Tobias", text: "write the memo" },
    { owner: "Tobias", text: "call the vendor" },
  ]);
});

test('a "To do" heading holds actions, in each spelling', () => {
  for (const heading of ["To do", "To-do", "Todo", "To dos"])
    expect(parseSummary(`## ${heading}\n- **Dana:** ship it`).actions).toEqual([
      { owner: "Dana", text: "ship it" },
    ]);
});

test("the meeting id is read from frontmatter of any length", () => {
  const long = `---\n${Array.from({ length: 40 }, (_, i) => `k${i}: v`).join("\n")}\nyogurt_id: "m-9"\ntasks: pending\n---\nbody\nyogurt_id: "not-this"\n`;
  expect(noteId(long)).toBe("m-9");
  expect(tasksPending(long)).toBe(true);
  expect(noteId('body\nyogurt_id: "m-9"\n')).toBeUndefined();
  expect(setField(long, "tasks", "added")).toContain(
    "\ntasks: added\n---\nbody",
  );
});

test("negative: a summary with no action heading gives no actions, and an empty one nothing", () => {
  expect(parseSummary("## Topic\n- **Note:** a point").actions).toEqual([]);
  expect(parseSummary("")).toEqual({ actions: [], decisions: [], topics: [] });
});

test("the note follows the template: frontmatter, Shareable, then the Record with task ids", () => {
  const parts = parseSummary(SUMMARY);
  const note = renderNote(
    meeting(),
    parts,
    opts({ tasks: [{ id: "t-1" }, { error: "tasks add: refused" }] }),
  );
  expect(note.split("\n---\n")[0]).toBe(
    [
      "---",
      "type: meeting",
      'client: "Acme"',
      "status: active",
      "stage: post-meeting",
      "tags: [meeting]",
      'created: "2026-12-15"',
      'date: "2026-12-15"',
      "source: yogurt",
      'yogurt_id: "m-1"',
      "written_from: yogurt-summary",
      "tasks: pending",
    ].join("\n"),
  );
  expect(note).toContain("# Weekly standup, 15 December 2026\n");
  expect(note).toContain(
    "Audio: [me](file:///Users/u/Library/Yogurt/a%20b/me.m4a), [them](file:///Users/u/Library/Yogurt/a%20b/them.m4a) (kept by Yogurt)",
  );
  expect(note).toContain("09:31 to 09:38 Europe/London, Teams.");
  expect(note).toContain("Summary of Weekly standup, 15 Dec.");
  expect(note).toContain(
    "**Acme:** Dana Reyes.\n**globex.example:** Lee Park.\n**Company not given:** Sam.",
  );
  expect(note).toContain(
    "#### Release plan\n\n- The release moves to **Friday**.",
  );
  expect(note).toContain("### Decisions\n\n- Ship on Friday.");
  expect(note).toContain(
    "### Actions\n\n- [ ] Dana: send the test report.\n- [ ] Owner not named: Book the review; with the whole team",
  );
  expect(note).toContain("- Dana: send the test report. Task t-1.");
  expect(note).toContain(
    "- Owner not named: Book the review; with the whole team. No task: tasks add: refused.",
  );
});

test("negative: a summary with nothing in it says so instead of leaving sections empty", () => {
  const note = renderNote(
    meeting({ attendees: [] }),
    parseSummary(""),
    opts({ audio: [] }),
  );
  expect(note).toContain("No audio kept");
  expect(note).toContain("### Attendees\n\nNone listed in Yogurt.");
  expect(note).toContain("### Summary\n\nNone in Yogurt's summary.");
  expect(note).toContain("### Actions\n\nNone in Yogurt's summary.");
  expect(note).not.toContain("## Record");
});

test("task ids go into the Record's lines only", () => {
  const parts = parseSummary(SUMMARY);
  const before = renderNote(meeting(), parts, opts());
  const after = withTasks(before, parts.actions, [
    { id: "t-1" },
    { id: "t-2" },
  ]);
  expect(after).toContain("- [ ] Dana: send the test report.\n");
  expect(after).toContain("- Dana: send the test report. Task t-1.\n");
  expect(after).toContain(
    "- Owner not named: Book the review; with the whole team. Task t-2.\n",
  );
});

test("a file name drops the characters a file name cannot hold", () => {
  expect(fileTitle(' A/B: "C" <d>? ')).toBe("AB C d");
  expect(fileTitle("///")).toBe("Meeting");
  expect(plain("send **the** `report`")).toBe("send the report");
});

test("a new note is written once; a note for another meeting with that name gets the start time", () => {
  const dir = mkdtempSync(join(tmpdir(), "summary-note-"));
  const parts = parseSummary(SUMMARY);
  const first = writeNote(dir, meeting(), parts, opts());
  expect(first).toEqual({
    appended: false,
    existing: false,
    path: join(dir, "2026-12-15 Weekly standup.md"),
  });
  expect(writeNote(dir, meeting(), parts, opts()).existing).toBe(true);

  const other = writeNote(dir, meeting({ id: "m-2" }), parts, opts());
  expect(other.path).toBe(join(dir, "2026-12-15 Weekly standup 0931.md"));
  expect(readFileSync(other.path, "utf8")).toContain('yogurt_id: "m-2"');
});

test("prep notes keep what they hold and get the call's notes at the end, one heading level down", () => {
  const dir = mkdtempSync(join(tmpdir(), "summary-note-"));
  const path = join(dir, "2026-12-15 Weekly standup.md");
  writeFileSync(
    path,
    "---\ntype: meeting\nstage: pre-meeting\n---\n\n# Prep\n\nAsk about the release.\n",
  );
  const r = writeNote(dir, meeting(), parseSummary(SUMMARY), opts());
  expect(r).toEqual({ appended: true, existing: false, path });
  const text = readFileSync(path, "utf8");
  expect(text).toStartWith(
    '---\ntype: meeting\nstage: post-meeting\nsource: yogurt\nyogurt_id: "m-1"\nwritten_from: yogurt-summary\ntasks: pending\n---\n\n# Prep\n\nAsk about the release.\n\n## Notes from the call\n\n',
  );
  expect(text).toContain("\n### Shareable\n");
  expect(text).toContain("\n##### Release plan\n");
  expect(text).not.toContain("# Weekly standup, 15 December 2026");
  // The next write finds the meeting's id and leaves the note alone.
  expect(
    writeNote(dir, meeting(), parseSummary(SUMMARY), opts()).existing,
  ).toBe(true);
});
