/**
 * jev — a second judge for "does this worker's reply answer this open
 * ask?", from TypeSafe's Jev. Jev gives a probability, and code decides: a
 * probability at or above `yes` or at or below `no` settles the question,
 * and anything between leaves it to the text rule in waiting.ts. Off unless
 * day.json's `jev.on` is true.
 *
 * Only an ask's text and the reply's text are sent, and only when the ask's
 * client is in `jev.clients` and neither text names a client, matches a
 * blocked term, or holds an email address or a long number. Anything else
 * stays with the rule. The calls are in jev.system.ts.
 */

/** The switch and its settings, from day.json's `jev` block. */
export interface JevConfig {
  /** Ask Jev in the To do sweep. Default false. */
  on?: boolean;
  /** Also ask Jev which of several asks an answer settles, in `respond.ts answered`. Needs `on`. Default false. */
  answers?: boolean;
  /** The model, by version, never the moving alias. */
  model?: string;
  /** A probability at or above this is a yes. */
  yes?: number;
  /** A probability at or below this is a no. */
  no?: number;
  /** The clients whose asks may be sent, by id. Default: the home client only. */
  clients?: string[];
  /** A file of extended regular expressions, one per line, that keep a text from being sent. */
  termsFile?: string;
  /** The most calls one sweep or one answer makes; the rule decides the rest. Default 10. */
  maxCalls?: number;
  /** People's names and the role that replaces each before a text is sent, such as "Sam": "the reviewer". */
  roles?: Record<string, string>;
  /** The secret reference `op read` takes for the API key. */
  keyRef?: string;
  /** The file that holds the 1Password service account's token. */
  tokenFile?: string;
}

export const JEV_DEFAULTS = {
  maxCalls: 10,
  model: "jev-1.16.0",
  yes: 0.7,
  no: 0.3,
  keyRef: "op://Agents/TypeSafe Jev/api_key",
  tokenFile: "~/.config/op/atlas-agents.token",
} as const;

/** A request to Jev's System One endpoint. */
export interface JevRequest {
  model: string;
  state: Record<string, unknown>;
  questions: Record<
    string,
    {
      type: "noul";
      instructions: string;
      criteria: { true: string; false: string };
    }
  >;
}

/** The question the sweep asks: does the worker's new To do list still hold the ask? */
export const STILL_ASKED = {
  type: "noul" as const,
  instructions:
    "Does an item in `to_do` ask the operator for the same thing that `ask` asks for?",
  criteria: {
    true: "One item in `to_do` asks for the same decision or action as `ask`, even in other words or with more detail.",
    false:
      "Every item in `to_do` asks for other work, such as a different pull request, a different decision or a later step.",
  },
};

/** The question `respond.ts answered` asks: does the answer settle the ask? */
export const SETTLES = {
  type: "noul" as const,
  instructions: "Does `answer` give what `ask` asks the operator for?",
  criteria: {
    true: "`answer` makes the decision, gives the fact, or reports the action that `ask` asks for.",
    false:
      "`answer` is about other work, or reports progress while what `ask` asks for is still to come.",
  },
};

/** The request for one ask against a worker's To do list. */
export const stillAskedRequest = (
  model: string,
  ask: string,
  toDo: readonly string[],
): JevRequest => ({
  model,
  state: { ask, to_do: [...toDo] },
  questions: { still_asked: STILL_ASKED },
});

/** The request for one ask against an answer or a worker's DONE line. */
export const settlesRequest = (
  model: string,
  ask: string,
  answer: string,
): JevRequest => ({
  model,
  state: { ask, answer },
  questions: { settles: SETTLES },
});

/** The probability of yes for one question, or null when the reply does not carry it. */
export function noulOf(response: unknown, question: string): number | null {
  const answer = (response as { answers?: Record<string, unknown> })?.answers?.[
    question
  ] as { noul?: unknown; type?: unknown } | undefined;
  return answer?.type === "noul" &&
    typeof answer.noul === "number" &&
    answer.noul >= 0 &&
    answer.noul <= 1
    ? answer.noul
    : null;
}

/** A judgement and who made it. */
export interface Judged {
  value: boolean;
  by: "jev" | "rule";
  /** Jev's probability, when it was asked. */
  p?: number;
}

/**
 * Settle a yes-or-no question: Jev's answer when it is clear, else the rule.
 * A null probability (not asked, not allowed, or the call failed) is the rule.
 */
export function decide(
  p: number | null,
  rule: boolean,
  thresholds: { yes: number; no: number },
): Judged {
  if (p === null) return { value: rule, by: "rule" };
  if (p >= thresholds.yes) return { value: true, by: "jev", p };
  if (p <= thresholds.no) return { value: false, by: "jev", p };
  return { value: rule, by: "rule", p };
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
/** Six digits or more, with at most one space or hyphen between two: an account, phone or personal number, never needed to judge an ask. */
const LONG_NUMBER = /\d(?:[ -]?\d){5,}/;
/** An ISO date, which is not a long number and is left out before the test. */
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}\b/g;

/**
 * A text with each person's name replaced by their role, as whole words in
 * any case, with a possessive "'s" kept. Longer names go first, so a full
 * name is replaced before a first name inside it.
 */
export function withRoles(
  text: string,
  roles: Readonly<Record<string, string>>,
): string {
  let out = text;
  for (const name of Object.keys(roles).sort((a, b) => b.length - a.length)) {
    const n = name.trim();
    if (!n) continue;
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"),
      () => roles[name]!,
    );
  }
  return out;
}

/**
 * Whether a text may go to Jev: none of the client names or blocked terms
 * in it, and no email address or long number. Names match as whole words,
 * without case.
 */
export function sendable(
  text: string,
  blocked: { names: readonly string[]; terms: readonly RegExp[] },
): boolean {
  if (EMAIL.test(text) || LONG_NUMBER.test(text.replace(ISO_DATE, " ")))
    return false;
  const lower = text.toLowerCase();
  for (const name of blocked.names) {
    const n = name.trim().toLowerCase();
    if (!n) continue;
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (
      new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(
        lower,
      )
    )
      return false;
  }
  return !blocked.terms.some((term) => term.test(text));
}

/**
 * The lines of a term file as patterns, without case. Blank lines and lines
 * that start with # are left out. A line that is not a valid JavaScript
 * pattern, or that uses a POSIX class or a word edge such as \<, blocks
 * everything.
 */
export function termPatterns(file: string): RegExp[] {
  const out: RegExp[] = [];
  for (const raw of file.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    // A POSIX class such as [[:space:]], or a word edge \< or \>, compiles in JavaScript but matches something else.
    if (line.includes("[[:") || /\\[<>]/.test(line)) return [/[\s\S]/];
    try {
      out.push(new RegExp(line, "i"));
    } catch {
      return [/[\s\S]/];
    }
  }
  return out;
}

/** The settings with their defaults, and whether Jev may be asked about a client's asks. */
export function jevSettings(
  config: JevConfig | undefined,
  homeClientId?: string,
  operator?: string,
) {
  const on = config?.on === true;
  const clients = new Set(
    (config?.clients ?? (homeClientId ? [homeClientId] : [])).map((c) =>
      c.toLowerCase(),
    ),
  );
  return {
    on,
    answers: on && config?.answers === true,
    model: config?.model ?? JEV_DEFAULTS.model,
    yes: config?.yes ?? JEV_DEFAULTS.yes,
    no: config?.no ?? JEV_DEFAULTS.no,
    keyRef: config?.keyRef ?? JEV_DEFAULTS.keyRef,
    tokenFile: config?.tokenFile ?? JEV_DEFAULTS.tokenFile,
    termsFile: config?.termsFile,
    maxCalls: config?.maxCalls ?? JEV_DEFAULTS.maxCalls,
    roles: {
      ...(operator?.trim() ? { [operator.trim()]: "the operator" } : {}),
      ...config?.roles,
    },
    allows: (clientId: string | undefined) =>
      on && !!clientId && clients.has(clientId.toLowerCase()),
  };
}

export type JevSettings = ReturnType<typeof jevSettings>;

/**
 * The client ids and names no text may hold: those of every client in the
 * config that may not be sent, so an allowed client can name its own work.
 */
export const blockedNames = (
  clients: Readonly<Record<string, { name?: string }>>,
  allows: (clientId: string) => boolean,
): string[] =>
  Object.entries(clients)
    .filter(([id]) => !allows(id))
    .flatMap(([id, c]) => [id, c.name ?? ""]);
