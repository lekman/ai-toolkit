/**
 * Shared Microsoft Graph client: config, accounts, token cache with refresh, fetch.
 *
 * Config:  ~/.claude/calendar.json
 *   The top-level tenant, clientId, timezone and calendars are the default
 *   account. `accounts` holds more, one per tenant, chosen with `--account
 *   <name>` or CALENDAR_ACCOUNT.
 * Tokens:  ~/.claude/calendar-token.json for the default account, and
 *          ~/.claude/calendar-token-<name>.json for a named one (0600; the
 *          refresh token rotates on use)
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const SCOPE =
  "https://graph.microsoft.com/Calendars.Read offline_access openid profile";

export interface CalendarConfig {
  name: string;
  kind: "meetings" | "admin";
}

/** One tenant's app and the calendars read from its mailbox. */
export interface Config {
  tenant: string;
  clientId: string;
  timezone?: string;
  calendars: CalendarConfig[];
}

/** The file: the default account at the top level, named accounts below. */
export interface ConfigFile extends Partial<Config> {
  cli?: string;
  accounts?: Record<string, Partial<Config>>;
}

export interface TokenCache {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
}

/** Raised for any auth/config failure the caller should surface loudly. */
export class AuthError extends Error {}

const ACCOUNT_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** The folder for config and tokens. Read at call time, so tests can move HOME. */
function claudeDir(): string {
  return join(process.env.HOME || homedir(), ".claude");
}

/** The config file, ~/.claude/calendar.json. */
export function configPath(): string {
  return join(claudeDir(), "calendar.json");
}

/** The default account's config and token files, for callers that predate accounts. */
export const CONFIG_PATH = configPath();
export const TOKEN_PATH = tokenPath();

/** The token cache: today's file name for the default account, a suffix for a named one. */
export function tokenPath(account?: string): string {
  return join(
    claudeDir(),
    account ? `calendar-token-${account}.json` : "calendar-token.json",
  );
}

/** The pending device code between `auth.ts start` and `finish`. */
export function pendingPath(account?: string): string {
  return join(
    claudeDir(),
    account
      ? `calendar-devicecode-${account}.json`
      : "calendar-devicecode.json",
  );
}

/**
 * The account named by `--account <name>`, else CALENDAR_ACCOUNT, else the
 * default. `--account` with no name is an error; it never falls back.
 */
export function accountName(
  argv: string[] = process.argv,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const i = argv.indexOf("--account");
  if (i > -1) {
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) {
      throw new AuthError("--account needs a name, such as --account globex.");
    }
  }
  const name = i > -1 ? argv[i + 1] : env.CALENDAR_ACCOUNT;
  if (!name) return undefined;
  if (!ACCOUNT_NAME.test(name)) {
    throw new AuthError(
      `Account name "${name}" must be lower case letters, digits and hyphens.`,
    );
  }
  return name;
}

/** Parse a JSON file. */
export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

/** Write JSON with owner-only permissions (0600). */
export function writePrivate(path: string, data: unknown): void {
  writeFileSync(path, JSON.stringify(data, null, 2));
  chmodSync(path, 0o600);
}

/** Load the config for an account, or fail with setup instructions. */
export function loadConfig(account?: string): Config {
  const path = configPath();
  if (!existsSync(path)) {
    throw new AuthError(
      `No config at ${path} — run scripts/setup-entra.sh first.`,
    );
  }
  const file = readJson<ConfigFile>(path);
  const raw = account ? file.accounts?.[account] : file;
  if (!raw) {
    throw new AuthError(
      `No account "${account}" in ${path} — run ACCOUNT=${account} scripts/setup-entra.sh in that tenant first.`,
    );
  }
  if (!raw.tenant || !raw.clientId) {
    throw new AuthError(
      `${account ? `Account "${account}"` : "The default account"} in ${path} has no tenant or clientId — run scripts/setup-entra.sh.`,
    );
  }
  return {
    tenant: raw.tenant,
    clientId: raw.clientId,
    timezone: raw.timezone ?? file.timezone,
    calendars: raw.calendars ?? [],
  };
}

/** OAuth token endpoint for a tenant. */
export function tokenUrl(tenant: string): string {
  return `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`;
}

/** How to sign in again, for an error message. */
export function signInHint(account?: string): string {
  const flag = account ? ` --account ${account}` : "";
  return `run \`bun src/auth.ts start${flag}\`, then \`bun src/auth.ts finish${flag}\``;
}

/** Return a valid access token, refreshing (and re-caching) if expired. */
export async function accessToken(account?: string): Promise<string> {
  const { tenant, clientId } = loadConfig(account);
  const path = tokenPath(account);
  if (!existsSync(path)) {
    throw new AuthError(`Not signed in — ${signInHint(account)}.`);
  }
  const cache = readJson<TokenCache>(path);
  if (Date.now() < cache.expires_at - 60_000) return cache.access_token;

  const res = await fetch(tokenUrl(tenant), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      refresh_token: cache.refresh_token,
      scope: SCOPE,
    }),
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new AuthError(
      `Token refresh failed: ${data.error} — sign in again: ${signInHint(account)}.`,
    );
  }
  writePrivate(path, {
    access_token: data.access_token as string,
    refresh_token: (data.refresh_token as string) ?? cache.refresh_token,
    expires_at: Date.now() + (data.expires_in as number) * 1000,
  } satisfies TokenCache);
  return data.access_token as string;
}

/**
 * GET a Graph v1.0 path, or a full `@odata.nextLink` URL. Bodies come back as
 * plain text, times in `timezone`.
 */
export async function graph<T>(
  path: string,
  timezone = "Europe/London",
  account?: string,
): Promise<T> {
  const token = await accessToken(account);
  const url = path.startsWith("https://")
    ? path
    : `https://graph.microsoft.com/v1.0${path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Prefer: `outlook.timezone="${timezone}", outlook.body-content-type="text"`,
    },
  });
  if (!res.ok) {
    throw new AuthError(
      `Graph ${path} failed: HTTP ${res.status} ${await res.text()}`,
    );
  }
  return (await res.json()) as T;
}

/** One page of a Graph collection. */
export interface GraphPage<T> {
  value: T[];
  "@odata.nextLink"?: string;
}

/** Every item of a Graph collection, following `@odata.nextLink`. */
export async function allPages<T>(
  path: string,
  get: (path: string) => Promise<GraphPage<T>>,
): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = path;
  while (next) {
    const page: GraphPage<T> = await get(next);
    out.push(...page.value);
    next = page["@odata.nextLink"];
  }
  return out;
}

/** The mailbox's calendars, every page of them. */
export async function listCalendars(
  timezone?: string,
  account?: string,
): Promise<Array<{ name: string; id: string }>> {
  return allPages("/me/calendars", (p) =>
    graph<GraphPage<{ name: string; id: string }>>(p, timezone, account),
  );
}

/** True for a real YYYY-MM-DD date; 2026-02-30 is false. */
export function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}
