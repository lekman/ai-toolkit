/**
 * roster — find which Commander roster agent a session belongs to: the
 * roster's names, a session's name from its session record, and the match
 * between them.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "-");

/** The roster name a session name falls under, if any. */
export function rosterMatch(
  session: string,
  names: readonly string[],
): null | string {
  const s = norm(session);
  if (!s) return null;
  return (
    names.find((n) => s === norm(n) || s.startsWith(`${norm(n)}-`)) ?? null
  );
}

/** The roster's commander and agent names, or none without a readable roster. */
export function rosterNames(path: string): {
  commander: null | string;
  names: string[];
} {
  try {
    const r = JSON.parse(readFileSync(path, "utf8"));
    const commander = typeof r.commander === "string" ? r.commander : null;
    const agents = Array.isArray(r.agents) ? r.agents : [];
    const names = agents
      .map((a: { name?: unknown }) =>
        typeof a?.name === "string" ? a.name : "",
      )
      .filter(Boolean);
    return { commander, names: commander ? [commander, ...names] : names };
  } catch {
    return { commander: null, names: [] };
  }
}

/** A session's name from the session records, by its id. */
export function sessionName(dir: string, sessionId: string): null | string {
  if (!sessionId) return null;
  let files: string[];
  try {
    files = readdirSync(dir);
  } catch {
    return null;
  }
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    try {
      const rec = JSON.parse(readFileSync(join(dir, f), "utf8"));
      if (rec?.sessionId === sessionId && typeof rec.name === "string")
        return rec.name;
    } catch {
      // a record being rewritten: skip it
    }
  }
  return null;
}
