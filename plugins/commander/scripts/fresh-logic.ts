/**
 * fresh-logic — what `/commander:restart fresh` decides before it touches a
 * terminal: which files the new Commander reads, which ledger rows a fresh
 * start would lose, and the prompt the new session starts with.
 */

/** One row of the ledger table. */
export interface LedgerRow {
  agent: string;
  id: string;
  result: string;
  status: string;
  task: string;
}

/** The files a fresh Commander starts from. */
export interface StartFiles {
  charter: string;
  commander: string;
  handover: string;
  ledger: string;
}

/** A ledger row a fresh start would lose, and why. */
export interface Lost {
  row: LedgerRow;
  why: string;
}

const STATUSES = [
  "queued",
  "sent",
  "done",
  "blocked",
  "decision",
  "orphaned",
  "cancelled",
];

/** A path with a leading `~` replaced by the home folder. */
export function expand(path: string, home: string): string {
  if (path === "~") return home;
  return path.startsWith("~/") ? home + path.slice(1) : path;
}

/**
 * The files a fresh Commander reads, from the roster. `charter` is empty
 * when the roster has no such key.
 */
export function startFiles(
  roster: Record<string, unknown>,
  home: string,
  commanderHome: string,
): StartFiles {
  const text = (v: unknown, fallback: string) =>
    typeof v === "string" && v.trim() ? v.trim() : fallback;
  const commander = text(roster.commander, "Commander");
  const charter = text(roster.charter, "");
  return {
    charter: charter ? expand(charter, home) : "",
    commander,
    handover: `${commanderHome}/handovers/${commander}.md`,
    ledger: expand(text(roster.ledger, `${commanderHome}/ledger.md`), home),
  };
}

/** The rows of the ledger's Markdown table. A pipe written as `\|` stays in its cell. */
export function ledgerRows(markdown: string): LedgerRow[] {
  const rows: LedgerRow[] = [];
  for (const line of markdown.split("\n")) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line
      .trim()
      .replace(/^\||\|$/g, "")
      .split(/(?<!\\)\|/)
      .map((c) => c.replaceAll("\\|", "|").trim());
    if (cells.length < 7) continue;
    const [id, agent, task, , status, , result] = cells;
    if (id === "Id" || /^:?-+:?$/.test(id)) continue;
    rows.push({ agent, id, result, status: status.toLowerCase(), task });
  }
  return rows;
}

/**
 * The rows whose state lives only in the old conversation. A fresh Commander
 * reads the ledger and the brief files, so it cannot act on these:
 * a queued row with no brief file, a decision or blocked row with no result,
 * and a row with a status the ledger does not define.
 */
export function lostRows(
  rows: readonly LedgerRow[],
  briefIds: ReadonlySet<string>,
): Lost[] {
  const lost: Lost[] = [];
  for (const row of rows) {
    if (!STATUSES.includes(row.status))
      lost.push({ row, why: `status "${row.status}" is not a ledger status` });
    else if (row.status === "queued" && !briefIds.has(row.id))
      lost.push({ row, why: `queued, and briefs/${row.id}.md is missing` });
    else if (
      (row.status === "decision" || row.status === "blocked") &&
      !row.result
    )
      lost.push({ row, why: `${row.status}, and Result is empty` });
  }
  return lost;
}

/** The first prompt of a fresh Commander. One line, so a shell can carry it. */
export function bootPrompt(f: StartFiles): string {
  return [
    `You are ${f.commander}, started fresh by /commander:restart fresh.`,
    "The conversation before this one is gone, and these files hold what you need.",
    `1. Read the charter at ${f.charter}.`,
    `2. Read the handover at ${f.handover}.`,
    `3. Read the ledger at ${f.ledger}.`,
    "4. Start the waiter and schedule the check-in, as the charter's start-up steps say.",
    "5. Report back in one line: the files you read, the number of open ledger rows, and whether the waiter and the check-in run.",
    "Send no handoff before that report.",
  ].join(" ");
}
