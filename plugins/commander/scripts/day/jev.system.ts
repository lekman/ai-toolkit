/**
 * The calls to TypeSafe's Jev for jev.ts. Each call reads the API key from
 * 1Password through the agents' service account in the same shell command
 * that sends the request, so the key is never in an argument list, a file
 * or this process's memory. TYPESAFE_API_KEY, when set, is used instead.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import type { Config } from "./io.ts";
import type { Waiting } from "./waiting.ts";

import {
  blockedNames,
  decide,
  type JevRequest,
  jevSettings,
  type JevSettings,
  noulOf,
  sendable,
  settlesRequest,
  stillAskedRequest,
  termPatterns,
  withRoles,
} from "./jev.ts";
import { askOf, sameSubject } from "./waiting.ts";

const ENDPOINT = "https://api.typesafe.ai/v1/systemone";

const expand = (path: string) => path.replace(/^~(?=\/|$)/, homedir());

/** The patterns in the settings' term file; a file that is named but missing blocks everything. */
export function termsOf(settings: JevSettings): RegExp[] {
  if (!settings.termsFile) return [];
  const path = expand(settings.termsFile);
  try {
    return existsSync(path)
      ? termPatterns(readFileSync(path, "utf8"))
      : [/[\s\S]/];
  } catch {
    // A file that cannot be read, such as a folder, blocks every text.
    return [/[\s\S]/];
  }
}

/**
 * The calls one sweep or one answer may still make. A failed call stops the
 * rest, so an outage costs one timeout and not one for each ask.
 */
export interface Budget {
  left: number;
  failed: boolean;
}

/** Send a request within a budget: null when the budget is spent or a call already failed. */
export function within(
  budget: Budget | undefined,
  send: () => number | null,
  warnings: string[],
): number | null {
  if (budget && (budget.failed || budget.left <= 0)) return null;
  if (budget) budget.left -= 1;
  try {
    return send();
  } catch (error) {
    if (budget) budget.failed = true;
    warnings.push((error as Error).message);
    return null;
  }
}

/**
 * Send one request and give the parsed reply. Throws when the call fails, so
 * a failure is never read as a no.
 */
export function callJev(request: JevRequest, settings: JevSettings): unknown {
  const dir = mkdtempSync(join(tmpdir(), "jev-"));
  const body = join(dir, "body.json");
  try {
    writeFileSync(body, JSON.stringify(request), { mode: 0o600 });
    const script = [
      'key="${TYPESAFE_API_KEY:-}"',
      'if [ -z "$key" ]; then key="$(OP_SERVICE_ACCOUNT_TOKEN="$(cat "$JEV_TOKEN_FILE")" op read "$JEV_KEY_REF")" || exit 90; fi',
      'printf "Authorization: Bearer %s\\n" "$key" | curl -sS --max-time 20 -H @- -H "Content-Type: application/json" --data-binary @"$JEV_BODY" -w "\\n%{http_code}" "$JEV_ENDPOINT"',
    ].join("\n");
    const result = spawnSync("/bin/sh", ["-c", script], {
      encoding: "utf8",
      env: {
        ...process.env,
        JEV_BODY: body,
        JEV_ENDPOINT: ENDPOINT,
        JEV_KEY_REF: settings.keyRef,
        JEV_TOKEN_FILE: expand(settings.tokenFile),
      },
      timeout: 60_000,
    });
    if (result.status === 90)
      throw new Error("Jev: the API key could not be read from 1Password.");
    if (result.status !== 0)
      throw new Error(
        `Jev: the call failed (${result.stderr.trim() || result.status}).`,
      );
    const lines = result.stdout.trimEnd().split("\n");
    const code = lines.pop();
    if (code !== "200") throw new Error(`Jev: HTTP ${code}.`);
    return JSON.parse(lines.join("\n"));
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}

/** The probability in a reply. A reply without one counts as a failed call, so it is never read as a no. */
function answerOf(response: unknown, question: string): number {
  const p = noulOf(response, question);
  if (p === null)
    throw new Error(`Jev: the reply has no answer to ${question}.`);
  return p;
}

/** What a judge needs to know about the clients' names. */
export interface Blocked {
  names: readonly string[];
  terms: readonly RegExp[];
}

/**
 * Jev's probability that a worker's To do list still holds an ask, or null
 * when the ask may not be sent or the call failed. A failure goes to
 * warnings and leaves the question to the rule.
 */
export function stillAsked(
  settings: JevSettings,
  blocked: Blocked,
  input: { clientId?: string; ask: string; toDo: readonly string[] },
  warnings: string[] = [],
  budget?: Budget,
): number | null {
  if (!settings.allows(input.clientId)) return null;
  const ask = withRoles(input.ask, settings.roles);
  const toDo = input.toDo.map((t) => withRoles(t, settings.roles));
  if (![ask, ...toDo].every((t) => sendable(t, blocked))) return null;
  return within(
    budget,
    () =>
      answerOf(
        callJev(stillAskedRequest(settings.model, ask, toDo), settings),
        "still_asked",
      ),
    warnings,
  );
}

/** Jev's probability that an answer settles an ask, or null as for stillAsked. */
export function settles(
  settings: JevSettings,
  blocked: Blocked,
  input: { clientId?: string; ask: string; answer: string },
  warnings: string[] = [],
  budget?: Budget,
): number | null {
  if (!settings.allows(input.clientId)) return null;
  const ask = withRoles(input.ask, settings.roles);
  const answer = withRoles(input.answer, settings.roles);
  if (![ask, answer].every((t) => sendable(t, blocked))) return null;
  return within(
    budget,
    () =>
      answerOf(
        callJev(settlesRequest(settings.model, ask, answer), settings),
        "settles",
      ),
    warnings,
  );
}

/** The client names in the config, by id and by name, which no text sent to Jev may hold. */
/** The settings for a config, with the operator's name as one of the roles. */
export const settingsOf = (config: Config) =>
  jevSettings(config.jev, config.homeClientId, config.operator);

/** What no text sent to Jev may hold, for a config. */
export function blockedOf(config: Config): Blocked {
  const settings = settingsOf(config);
  return {
    names: blockedNames(config.clients, (id) =>
      jevSettings({ ...config.jev, on: true }, config.homeClientId).allows(id),
    ),
    terms: termsOf(settings),
  };
}

/**
 * The sweep's judge with the switch on: Jev decides whether a list still
 * holds an ask when its answer is clear, and `sameText` decides the rest.
 * After `maxCalls` calls in one sweep, or after a call fails, the rule
 * decides alone. Only asks that are sent use up a call. A clear no
 * from Jev on an ask the rule saw listed is noted in warnings, because it
 * closes the ask. Once a call has failed, every ask left in the run stays
 * open. Undefined with the switch off, so the sweep keeps its own rule.
 */
export function heldJudge(
  config: Config,
  warnings: string[],
): ((ask: Waiting, items: readonly string[]) => boolean) | undefined {
  const settings = settingsOf(config);
  if (!settings.on) return undefined;
  const blocked = blockedOf(config);
  const budget: Budget = { left: settings.maxCalls, failed: false };
  return (ask, items) => {
    const text = askOf(ask);
    const rule = items.some((item) => sameSubject(text, item));
    const p = stillAsked(
      settings,
      blocked,
      { clientId: ask.clientId, ask: text, toDo: items },
      warnings,
      budget,
    );
    // A failed call keeps the ask open: an outage must not close asks.
    if (p === null && budget.failed) return true;
    const judged = decide(p, rule, settings);
    if (rule && !judged.value)
      warnings.push(
        `Jev closed ${ask.id}, which the text rule saw on the list (p ${p}).`,
      );
    return judged.value;
  };
}

/**
 * Which of several asks an answer settles, by Jev. Null, so the rule (ask
 * which) stands, when Jev is off or `jev.answers` is not set, when there are more asks than `maxCalls`,
 * when any answer falls between the thresholds, or when Jev says the answer
 * settles none of them.
 */
export function settledBy(
  config: Config,
  asks: readonly { id: string; clientId?: string; ask: string }[],
  answer: string,
  warnings: string[],
): string[] | null {
  const settings = settingsOf(config);
  if (!settings.answers || !asks.length || asks.length > settings.maxCalls)
    return null;
  const blocked = blockedOf(config);
  const budget: Budget = { left: settings.maxCalls, failed: false };
  const yes: string[] = [];
  for (const a of asks) {
    const judged = decide(
      settles(settings, blocked, { ...a, answer }, warnings, budget),
      false,
      settings,
    );
    // One unclear or failed answer leaves the choice to the rule, so the rest need no call.
    if (judged.by !== "jev") return null;
    if (judged.value) yes.push(a.id);
  }
  return yes.length ? yes : null;
}
