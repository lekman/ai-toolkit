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
import { askOf, sameText } from "./waiting.ts";

const ENDPOINT = "https://api.typesafe.ai/v1/systemone";

const expand = (path: string) => path.replace(/^~(?=\/|$)/, homedir());

/** The patterns in the settings' term file; a file that is named but missing blocks everything. */
export function termsOf(settings: JevSettings): RegExp[] {
  if (!settings.termsFile) return [];
  const path = expand(settings.termsFile);
  return existsSync(path)
    ? termPatterns(readFileSync(path, "utf8"))
    : [/[\s\S]/];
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
): number | null {
  if (!settings.allows(input.clientId)) return null;
  const ask = withRoles(input.ask, settings.roles);
  const toDo = input.toDo.map((t) => withRoles(t, settings.roles));
  if (![ask, ...toDo].every((t) => sendable(t, blocked))) return null;
  try {
    return noulOf(
      callJev(stillAskedRequest(settings.model, ask, toDo), settings),
      "still_asked",
    );
  } catch (error) {
    warnings.push((error as Error).message);
    return null;
  }
}

/** Jev's probability that an answer settles an ask, or null as for stillAsked. */
export function settles(
  settings: JevSettings,
  blocked: Blocked,
  input: { clientId?: string; ask: string; answer: string },
  warnings: string[] = [],
): number | null {
  if (!settings.allows(input.clientId)) return null;
  const ask = withRoles(input.ask, settings.roles);
  const answer = withRoles(input.answer, settings.roles);
  if (![ask, answer].every((t) => sendable(t, blocked))) return null;
  try {
    return noulOf(
      callJev(settlesRequest(settings.model, ask, answer), settings),
      "settles",
    );
  } catch (error) {
    warnings.push((error as Error).message);
    return null;
  }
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
 * After `maxCalls` calls in one sweep the rule decides alone. A clear no
 * from Jev on an ask the rule saw listed is noted in warnings, because it
 * closes the ask. Undefined with the switch off, so the sweep keeps its
 * own rule.
 */
export function heldJudge(
  config: Config,
  warnings: string[],
): ((ask: Waiting, items: readonly string[]) => boolean) | undefined {
  const settings = settingsOf(config);
  if (!settings.on) return undefined;
  const blocked = blockedOf(config);
  let calls = 0;
  return (ask, items) => {
    const text = askOf(ask);
    const rule = items.some((item) => sameText(text, item));
    if (calls >= settings.maxCalls) return rule;
    calls += 1;
    const p = stillAsked(
      settings,
      blocked,
      { clientId: ask.clientId, ask: text, toDo: items },
      warnings,
    );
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
 * which) stands, when Jev is off, when there are more asks than `maxCalls`,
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
  if (!settings.on || !asks.length || asks.length > settings.maxCalls)
    return null;
  const blocked = blockedOf(config);
  const judged = asks.map((a) => ({
    id: a.id,
    ...decide(
      settles(settings, blocked, { ...a, answer }, warnings),
      false,
      settings,
    ),
  }));
  if (!judged.every((j) => j.by === "jev")) return null;
  const yes = judged.filter((j) => j.value).map((j) => j.id);
  return yes.length ? yes : null;
}
