/** What several parts of the morning brief work out from its data. */
import type { BriefData } from "../io.ts";
import type { Ask, Decided } from "../waiting.ts";

/**
 * A client's name.
 * @param brief The brief.
 * @param id The client's id.
 * @returns The name, or the id when the brief does not know the client.
 */
export const clientName = (brief: BriefData, id: string) =>
  brief.clients.find((c) => c.clientId === id)?.name ?? id;

/**
 * The brief's asks. A brief that was not read again shows every ask it
 * started with as open.
 * @param brief The brief.
 * @returns The asks, open and decided.
 */
export const asksOf = (brief: BriefData): Ask[] =>
  brief.asks ??
  (brief.waiting ?? []).map((w) => ({ ...w, status: "open" as const }));

/**
 * Where each decided task stands. A row of the order is decided when its
 * task is, or when it is a decided ask.
 * @param brief The brief.
 * @returns The decision for each decided task, by task id.
 */
export function standing(brief: BriefData): Map<string, Decided> {
  const stands = new Map<string, Decided>(Object.entries(brief.order ?? {}));
  for (const ask of asksOf(brief))
    if (ask.status !== "open")
      for (const id of ask.ids)
        if (!stands.has(id)) stands.set(id, { ...ask, status: ask.status });
  return stands;
}
