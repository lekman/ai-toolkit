/**
 * Find a container engine, and start it if it is installed but not running.
 *
 * The distinction that matters is not "is Docker installed" but "can I talk to
 * a daemon right now". `docker` on PATH says nothing — the CLI is a separate
 * package from the engine, and on macOS the engine is a desktop app that may
 * simply not be open. So the check is a real API call, and the repair is
 * launching whichever app provides it.
 *
 * Two engines are supported. Docker covers OrbStack, Docker Desktop and a Linux
 * Docker Engine, which all run every container on one shared Linux kernel.
 * Apple's `container` runs each container in its own lightweight VM with its own
 * kernel. It has a different CLI, so the commands for each engine are built in
 * `commands.ts`.
 */

import { spawn, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, join } from "node:path";

/** An error whose message is shown to the user as-is, without a stack trace. */
export class UserError extends Error {}

/** The two command-line interfaces this tool can drive. */
export type EngineName = "apple" | "docker";
/** What the user asked for. `auto` picks by the order in `chooseEngine`. */
export type EngineChoice = "auto" | EngineName;

/** Which app provides the engine, when one can be identified. */
export type Provider =
  "Apple container" | "Docker Desktop" | "OrbStack" | "unknown";

export interface Engine {
  name: EngineName;
  /** The command every call for this engine goes through. */
  cli: "container" | "docker";
  provider: Provider;
  /** Server version reported by the engine. */
  version: string;
}

/**
 * Everything the engine code asks of the machine. The real one runs commands;
 * tests pass a fake, so detection and start-up can be checked without either
 * engine installed.
 */
export interface Host {
  /** stdout of a command, trimmed, or undefined when it exits non-zero. */
  capture(cmd: string, args: string[], timeoutMs: number): string | undefined;
  exists(path: string): boolean;
  /** Run a command with output on the terminal. True when it exits 0. */
  interactive(cmd: string, args: string[], timeoutMs: number): boolean;
  log(text: string): void;
  now(): number;
  platform: NodeJS.Platform;
  sleep(ms: number): Promise<void>;
  which(cmd: string): string | undefined;
}

/**
 * Find an executable on PATH. Walks PATH directly rather than shelling out to
 * `command -v`, which needs `shell: true` and trips Node's DEP0190 warning.
 */
export function which(cmd: string): string | undefined {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, cmd);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Not here, or not executable — keep looking.
    }
  }
  return undefined;
}

/** Run a command and return stdout, or undefined if it failed. */
export function capture(
  cmd: string,
  args: string[],
  timeoutMs = 60_000,
): string | undefined {
  const result = spawnSync(cmd, args, {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) return undefined;
  return result.stdout.trim();
}

/** Run a command with output going to the terminal; resolves to its exit code. */
export function run(cmd: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "inherit" });
    child.on("close", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
}

export const realHost: Host = {
  capture,
  exists: existsSync,
  interactive: (cmd, args, timeoutMs) =>
    spawnSync(cmd, args, { stdio: "inherit", timeout: timeoutMs }).status === 0,
  log: (text) => process.stderr.write(text),
  now: () => Date.now(),
  platform: process.platform,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  which,
};

/**
 * Read the engine choice from the flag or the environment.
 *
 * The flag wins over the environment, so a one-off `--engine docker` works on a
 * machine whose shell profile sets `CLAUDE_DOCKER_ENGINE=apple`.
 */
export function parseEngineChoice(
  flag: string | undefined,
  env: string | undefined = process.env.CLAUDE_DOCKER_ENGINE,
): EngineChoice {
  const value = (flag ?? env ?? "auto").trim().toLowerCase();
  if (value === "auto" || value === "apple" || value === "docker") return value;
  const source = flag === undefined ? "CLAUDE_DOCKER_ENGINE" : "--engine";
  throw new UserError(
    `${source} must be apple, docker, or auto, and "${value}" was given.`,
  );
}

/**
 * The first macOS release Apple container supports.
 *
 * Its README (1.7.1): "supported on macOS 26 ... We do not support older
 * versions of macOS". It can start on macOS 15 with network limits, but issues
 * found there are not fixed, so this tool does not offer it there.
 */
export const APPLE_MIN_MACOS = 26;

/**
 * Can Apple container run on this machine? Undefined when it can; otherwise
 * the reason it cannot, worded for the user.
 *
 * Apple silicon is read from `hw.optional.arm64` rather than `process.arch`,
 * because a Node built for Intel running under Rosetta reports `x64` on an
 * Apple silicon Mac.
 */
export function appleUnsupported(host: Host): string | undefined {
  if (host.platform !== "darwin") {
    return `Apple container runs only on macOS, and this is ${host.platform}.`;
  }
  if (host.capture("sysctl", ["-n", "hw.optional.arm64"], 5_000) !== "1") {
    return `Apple container needs a Mac with Apple silicon, and this Mac has an Intel processor.`;
  }
  const version = host.capture("sw_vers", ["-productVersion"], 5_000) ?? "";
  const major = Number.parseInt(version.split(".")[0] ?? "", 10);
  if (!Number.isFinite(major) || major < APPLE_MIN_MACOS) {
    return (
      `Apple container needs macOS ${APPLE_MIN_MACOS} or later, and this Mac runs ` +
      `macOS ${version || "of an unknown version"}.`
    );
  }
  return undefined;
}

const APPLE_NOT_INSTALLED = new UserError(
  `--engine apple was asked for, but the \`container\` command is not on your PATH.\n\n` +
    `  Install the signed package from https://github.com/apple/container/releases,\n` +
    `  then run \`container system start\` once and try again.`,
);

/**
 * Pick the engine.
 *
 * In `auto`, Apple container comes first when its CLI is installed on a Mac
 * that supports it, and Docker otherwise. A VM per container is the stronger
 * boundary, and installing `container` is a deliberate act, so having it is
 * read as wanting it. The choice depends on what is installed, not on what
 * happens to be running, so the same machine always gets the same engine.
 */
export function chooseEngine(choice: EngineChoice, host: Host): EngineName {
  if (choice === "docker") return "docker";
  const installed = host.which("container") !== undefined;
  if (choice === "apple") {
    const reason = appleUnsupported(host);
    if (reason) throw new UserError(`${reason}\nUse --engine docker instead.`);
    if (!installed) throw APPLE_NOT_INSTALLED;
    return "apple";
  }
  return installed && !appleUnsupported(host) ? "apple" : "docker";
}

// --- Docker ---------------------------------------------------------------

/**
 * Ask the daemon what it is.
 *
 * `docker info` fails when nothing is listening, which is the check that
 * matters. The OS string names the provider — OrbStack and Docker Desktop both
 * report themselves there, so the launcher does not have to guess from which
 * app happens to be installed.
 */
export function probeDocker(host: Host): Engine | undefined {
  const info = host.capture(
    "docker",
    ["info", "--format", "{{.ServerVersion}}\t{{.OperatingSystem}}"],
    20_000,
  );
  if (!info) return undefined;
  const [version = "", os = ""] = info.split("\t");
  const provider: Provider = os.includes("OrbStack")
    ? "OrbStack"
    : os.includes("Docker Desktop")
      ? "Docker Desktop"
      : "unknown";
  return { name: "docker", cli: "docker", provider, version };
}

/** Where each app lives, and how to start it without blocking. */
const APPS: {
  provider: Provider;
  bundle: string;
  /** A CLI that starts it, preferred over `open` when present. */
  starter?: string;
}[] = [
  {
    provider: "OrbStack",
    bundle: "/Applications/OrbStack.app",
    starter: "orb",
  },
  { provider: "Docker Desktop", bundle: "/Applications/Docker.app" },
];

/** Apps that are installed, in preference order. */
function installed(host: Host): Provider[] {
  return APPS.filter(
    (app) =>
      host.exists(app.bundle) || (app.starter && host.which(app.starter)),
  ).map((app) => app.provider);
}

/** Ask an app to start. Returns false if it could not even be launched. */
function launch(provider: Provider, host: Host): boolean {
  const app = APPS.find((candidate) => candidate.provider === provider);
  if (!app) return false;

  // `orb start` is synchronous and reports failure; `open -a` only says the app
  // was launched, which is why the CLI is preferred where one exists.
  if (app.starter && host.which(app.starter)) {
    if (host.capture(app.starter, ["start"], 120_000) !== undefined) {
      return true;
    }
  }
  if (host.platform !== "darwin") return false;
  return host.capture("open", ["-a", app.bundle], 30_000) !== undefined;
}

/** Wait for an engine to answer, or give up. */
async function waitFor(
  probe: () => Engine | undefined,
  timeoutMs: number,
  host: Host,
): Promise<Engine | undefined> {
  const deadline = host.now() + timeoutMs;
  for (;;) {
    const engine = probe();
    if (engine) return engine;
    if (host.now() > deadline) return undefined;
    await host.sleep(1500);
  }
}

const NOTHING_INSTALLED = new UserError(
  `No container engine found.\n\n` +
    `  Install one, then run this again:\n\n` +
    `    OrbStack        https://orbstack.dev   ${"(lighter, faster on a Mac)"}\n` +
    `    Docker Desktop  https://docker.com/products/docker-desktop\n` +
    `    Apple container https://github.com/apple/container/releases  (a VM per container)\n\n` +
    `  OrbStack and Docker Desktop provide the \`docker\` command; Apple container\n` +
    `  provides \`container\`. On Linux, install the Docker Engine and make sure the\n` +
    `  service is running.`,
);

async function ensureDocker(
  options: { start: boolean; timeoutMs?: number },
  host: Host,
): Promise<Engine> {
  const running = probeDocker(host);
  if (running) return running;

  if (!host.which("docker")) {
    // No CLI at all. Distinguish "engine installed but CLI missing" from
    // "nothing here", because the fix is different.
    const apps = installed(host);
    if (apps.length === 0) throw NOTHING_INSTALLED;
    throw new UserError(
      `${apps[0]} is installed but the \`docker\` command is not on your PATH.\n` +
        `Open ${apps[0]} once to finish its setup, then run this again.`,
    );
  }

  const apps = installed(host);
  if (apps.length === 0) {
    if (host.platform !== "darwin") {
      throw new UserError(
        `The docker command is installed but no daemon is responding.\n` +
          `Start it — usually \`sudo systemctl start docker\` — and try again.`,
      );
    }
    throw NOTHING_INSTALLED;
  }

  const provider = apps[0]!;
  if (!options.start) {
    throw new UserError(
      `${provider} is installed but not running, and --no-start was given.\n` +
        `Start it and try again.`,
    );
  }

  host.log(`[claude-docker] starting ${provider} … `);
  if (!launch(provider, host)) {
    host.log("failed\n");
    throw new UserError(
      `Could not start ${provider}. Start it yourself, then try again.`,
    );
  }
  const engine = await waitFor(
    () => probeDocker(host),
    options.timeoutMs ?? 120_000,
    host,
  );
  if (!engine) {
    host.log("timed out\n");
    throw new UserError(
      `${provider} did not become ready in time.\n` +
        `It may still be starting — wait a moment and try again.`,
    );
  }
  host.log("ready\n");
  return engine;
}

// --- Apple container ------------------------------------------------------

/** The first `x.y.z` in a version string, or the string unchanged. */
function shortVersion(text: string): string {
  return /\d+\.\d+(?:\.\d+)?/.exec(text)?.[0] ?? text;
}

/**
 * Ask Apple container whether its service is up.
 *
 * `container system status` exits 1 and reports "unregistered" or "not
 * running" when the API server is down. It can also report "unregistered" for
 * a server that is running but registered in another launchd session
 * (apple/container#2614), while `container system version` still lists the
 * server. So a server row in the version output counts as running too.
 */
export function probeApple(host: Host): Engine | undefined {
  const engine = (version: string): Engine => ({
    name: "apple",
    cli: "container",
    provider: "Apple container",
    version: shortVersion(version),
  });

  const status = host.capture(
    "container",
    ["system", "status", "--format", "json"],
    20_000,
  );
  if (status) {
    try {
      const parsed = JSON.parse(status) as {
        client?: { version?: string };
        server?: { version?: string };
        status?: string;
      };
      if (parsed.status === "running") {
        return engine(parsed.server?.version ?? parsed.client?.version ?? "");
      }
    } catch {
      // Not JSON: fall through to the version check.
    }
  }

  const version = host.capture(
    "container",
    ["system", "version", "--format", "json"],
    20_000,
  );
  if (!version) return undefined;
  try {
    const rows = JSON.parse(version) as {
      appName?: string;
      version?: string;
    }[];
    const server = rows.find((row) => row.appName === "container-apiserver");
    return server ? engine(server.version ?? "") : undefined;
  } catch {
    return undefined;
  }
}

async function ensureApple(
  options: { start: boolean; timeoutMs?: number },
  host: Host,
): Promise<Engine> {
  const running = probeApple(host);
  if (running) return running;

  if (!options.start) {
    throw new UserError(
      `Apple container is installed but not running, and --no-start was given.\n` +
        `Start it with \`container system start\` and try again.`,
    );
  }

  // Output goes to the terminal: on a first start, `container system start`
  // asks whether to download its default Linux kernel, and that question has
  // to reach the person who answers it.
  host.log(
    `[claude-docker] starting Apple container (container system start)\n`,
  );
  if (!host.interactive("container", ["system", "start"], 300_000)) {
    throw new UserError(
      `Could not start Apple container.\n` +
        `Run \`container system start\` yourself, then try again.`,
    );
  }
  const engine = await waitFor(
    () => probeApple(host),
    options.timeoutMs ?? 120_000,
    host,
  );
  if (!engine) {
    throw new UserError(
      `Apple container did not become ready in time.\n` +
        `Check \`container system status\`, then try again.`,
    );
  }
  host.log(`[claude-docker] Apple container ready\n`);
  return engine;
}

/**
 * Get a running engine, starting one if it is installed but idle.
 *
 * Starting the app is the whole point — a stopped Docker Desktop is the most
 * common reason a container command fails, and it fails with a socket error
 * that says nothing about the app being closed.
 */
export async function ensureEngine(options: {
  choice?: EngineChoice;
  host?: Host;
  start: boolean;
  timeoutMs?: number;
}): Promise<Engine> {
  const host = options.host ?? realHost;
  const name = chooseEngine(options.choice ?? "auto", host);
  return name === "apple"
    ? ensureApple(options, host)
    : ensureDocker(options, host);
}
