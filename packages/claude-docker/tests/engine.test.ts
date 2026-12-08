import { describe, expect, test } from "bun:test";

import {
  appleUnsupported,
  chooseEngine,
  ensureEngine,
  type Host,
  parseEngineChoice,
  probeApple,
  UserError,
} from "../src/lib/engine.ts";

/**
 * A machine described by what its commands print. A key is the command line;
 * a value is stdout, `undefined` for a failing command, or a list of outputs
 * returned one per call (the last one repeats).
 */
interface Machine {
  commands?: Record<string, (string | undefined)[] | string | undefined>;
  files?: string[];
  /** Commands run with output on the terminal, and whether they succeed. */
  interactive?: Record<string, boolean>;
  path?: string[];
  platform?: NodeJS.Platform;
}

function fakeHost(machine: Machine): Host & {
  calls: string[];
  logged: string;
} {
  const calls: string[] = [];
  const seen = new Map<string, number>();
  let clock = 0;
  const host = {
    calls,
    logged: "",
    capture(cmd: string, args: string[]) {
      const line = [cmd, ...args].join(" ");
      calls.push(line);
      const entry = machine.commands?.[line];
      if (!Array.isArray(entry)) return entry;
      const index = seen.get(line) ?? 0;
      seen.set(line, index + 1);
      return entry[Math.min(index, entry.length - 1)];
    },
    exists: (path: string) => machine.files?.includes(path) ?? false,
    interactive(cmd: string, args: string[]) {
      const line = [cmd, ...args].join(" ");
      calls.push(`interactive: ${line}`);
      return machine.interactive?.[line] ?? false;
    },
    log(text: string) {
      host.logged += text;
    },
    now: () => (clock += 1000),
    platform: machine.platform ?? "darwin",
    sleep: async () => undefined,
    which: (cmd: string) =>
      machine.path?.includes(cmd) ? `/usr/local/bin/${cmd}` : undefined,
  };
  return host;
}

const APPLE_SILICON_MAC = {
  "sysctl -n hw.optional.arm64": "1",
  "sw_vers -productVersion": "27.3",
};

const APPLE_RUNNING = JSON.stringify({
  status: "running",
  client: { version: "1.7.1" },
  server: {
    version:
      "container-apiserver version 1.7.1 (build: release, commit: a15b460)",
  },
});

const STATUS = "container system status --format json";
const VERSION = "container system version --format json";
const DOCKER_INFO =
  "docker info --format {{.ServerVersion}}\t{{.OperatingSystem}}";

describe("engine choice", () => {
  test("defaults to auto", () => {
    expect(parseEngineChoice(undefined, undefined)).toBe("auto");
  });

  test("the flag wins over the environment", () => {
    expect(parseEngineChoice("docker", "apple")).toBe("docker");
    expect(parseEngineChoice(undefined, "apple")).toBe("apple");
  });

  test("ignores case and spaces", () => {
    expect(parseEngineChoice(" Apple ", undefined)).toBe("apple");
  });

  test("names the source of a bad value", () => {
    expect(() => parseEngineChoice("podman", undefined)).toThrow(/--engine/);
    expect(() => parseEngineChoice(undefined, "podman")).toThrow(
      /CLAUDE_DOCKER_ENGINE/,
    );
  });
});

describe("Apple container platform check", () => {
  test("a recent Apple silicon Mac is supported", () => {
    expect(appleUnsupported(fakeHost({ commands: APPLE_SILICON_MAC }))).toBe(
      undefined,
    );
    expect(
      appleUnsupported(
        fakeHost({
          commands: { ...APPLE_SILICON_MAC, "sw_vers -productVersion": "26.0" },
        }),
      ),
    ).toBe(undefined);
  });

  test("refuses Linux", () => {
    expect(appleUnsupported(fakeHost({ platform: "linux" }))).toContain(
      "only on macOS",
    );
  });

  test("refuses an Intel Mac", () => {
    expect(
      appleUnsupported(
        fakeHost({
          commands: {
            ...APPLE_SILICON_MAC,
            "sysctl -n hw.optional.arm64": "0",
          },
        }),
      ),
    ).toContain("Apple silicon");
  });

  test("refuses macOS 15", () => {
    expect(
      appleUnsupported(
        fakeHost({
          commands: { ...APPLE_SILICON_MAC, "sw_vers -productVersion": "15.6" },
        }),
      ),
    ).toContain("macOS 26 or later");
  });
});

describe("engine selection", () => {
  test("auto prefers Apple container when it is installed and supported", () => {
    const host = fakeHost({
      commands: APPLE_SILICON_MAC,
      path: ["container", "docker"],
    });
    expect(chooseEngine("auto", host)).toBe("apple");
  });

  test("auto falls back to Docker without the container CLI", () => {
    const host = fakeHost({ commands: APPLE_SILICON_MAC, path: ["docker"] });
    expect(chooseEngine("auto", host)).toBe("docker");
  });

  test("auto skips Apple container on an unsupported Mac", () => {
    const host = fakeHost({
      commands: { ...APPLE_SILICON_MAC, "sw_vers -productVersion": "15.6" },
      path: ["container", "docker"],
    });
    expect(chooseEngine("auto", host)).toBe("docker");
  });

  test("docker is honoured even with Apple container installed", () => {
    const host = fakeHost({ commands: APPLE_SILICON_MAC, path: ["container"] });
    expect(chooseEngine("docker", host)).toBe("docker");
  });

  test("forcing apple without the CLI says how to install it", () => {
    const host = fakeHost({ commands: APPLE_SILICON_MAC });
    expect(() => chooseEngine("apple", host)).toThrow(
      /github.com\/apple\/container\/releases/,
    );
  });

  test("forcing apple on an unsupported machine refuses", () => {
    const host = fakeHost({ platform: "linux", path: ["container"] });
    expect(() => chooseEngine("apple", host)).toThrow(UserError);
    expect(() => chooseEngine("apple", host)).toThrow(/--engine docker/);
  });
});

describe("Apple container detection", () => {
  test("reads the server version from system status", () => {
    const host = fakeHost({ commands: { [STATUS]: APPLE_RUNNING } });
    expect(probeApple(host)).toEqual({
      name: "apple",
      cli: "container",
      provider: "Apple container",
      version: "1.7.1",
    });
  });

  test("a server listed by system version counts as running", () => {
    // `system status` exits 1 for a server registered in another launchd
    // session (apple/container#2614), while `system version` still lists it.
    const host = fakeHost({
      commands: {
        [STATUS]: undefined,
        [VERSION]: JSON.stringify([
          { appName: "container", version: "1.7.1" },
          {
            appName: "container-apiserver",
            version: "container-apiserver version 1.7.1 (build: release)",
          },
        ]),
      },
    });
    expect(probeApple(host)?.version).toBe("1.7.1");
  });

  test("not running when neither lists a server", () => {
    const host = fakeHost({
      commands: {
        [STATUS]: undefined,
        [VERSION]: JSON.stringify([{ appName: "container", version: "1.7.1" }]),
      },
    });
    expect(probeApple(host)).toBeUndefined();
  });
});

describe("ensureEngine with Apple container", () => {
  const installed = {
    path: ["container"],
  };

  test("returns a running engine without starting anything", async () => {
    const host = fakeHost({
      ...installed,
      commands: { ...APPLE_SILICON_MAC, [STATUS]: APPLE_RUNNING },
    });
    const engine = await ensureEngine({ host, start: true });
    expect(engine.name).toBe("apple");
    expect(host.calls.some((call) => call.startsWith("interactive:"))).toBe(
      false,
    );
  });

  test("--no-start refuses to start a stopped service", async () => {
    const host = fakeHost({
      ...installed,
      commands: {
        ...APPLE_SILICON_MAC,
        [STATUS]: undefined,
        [VERSION]: undefined,
      },
    });
    await expect(ensureEngine({ host, start: false })).rejects.toThrow(
      /--no-start was given/,
    );
  });

  test("starts a stopped service and waits for it", async () => {
    const host = fakeHost({
      ...installed,
      commands: {
        ...APPLE_SILICON_MAC,
        [STATUS]: [undefined, undefined, APPLE_RUNNING],
        [VERSION]: undefined,
      },
      interactive: { "container system start": true },
    });
    const engine = await ensureEngine({ host, start: true });
    expect(engine.version).toBe("1.7.1");
    expect(host.calls).toContain("interactive: container system start");
    expect(host.logged).toContain("Apple container ready");
  });

  test("a failed start says what to run", async () => {
    const host = fakeHost({
      ...installed,
      commands: {
        ...APPLE_SILICON_MAC,
        [STATUS]: undefined,
        [VERSION]: undefined,
      },
      interactive: { "container system start": false },
    });
    await expect(ensureEngine({ host, start: true })).rejects.toThrow(
      /container system start/,
    );
  });

  test("gives up when the service never answers", async () => {
    const host = fakeHost({
      ...installed,
      commands: {
        ...APPLE_SILICON_MAC,
        [STATUS]: undefined,
        [VERSION]: undefined,
      },
      interactive: { "container system start": true },
    });
    await expect(
      ensureEngine({ host, start: true, timeoutMs: 3000 }),
    ).rejects.toThrow(/did not become ready/);
  });
});

describe("ensureEngine with Docker", () => {
  test("names OrbStack from docker info", async () => {
    const host = fakeHost({
      path: ["docker"],
      commands: { [DOCKER_INFO]: "28.1.1\tOrbStack" },
    });
    const engine = await ensureEngine({ host, start: true });
    expect(engine).toEqual({
      name: "docker",
      cli: "docker",
      provider: "OrbStack",
      version: "28.1.1",
    });
  });

  test("names Docker Desktop", async () => {
    const host = fakeHost({
      path: ["docker"],
      commands: { [DOCKER_INFO]: "28.1.1\tDocker Desktop" },
    });
    expect((await ensureEngine({ host, start: true })).provider).toBe(
      "Docker Desktop",
    );
  });

  test("nothing installed lists all three engines", async () => {
    const host = fakeHost({});
    await expect(ensureEngine({ host, start: true })).rejects.toThrow(
      /Apple container/,
    );
  });

  test("--no-start refuses to start a stopped app", async () => {
    const host = fakeHost({
      path: ["docker"],
      files: ["/Applications/Docker.app"],
    });
    await expect(ensureEngine({ host, start: false })).rejects.toThrow(
      /Docker Desktop is installed but not running/,
    );
  });

  test("starts OrbStack with orb start", async () => {
    const host = fakeHost({
      path: ["docker", "orb"],
      commands: {
        [DOCKER_INFO]: [undefined, "28.1.1\tOrbStack"],
        "orb start": "",
      },
    });
    const engine = await ensureEngine({ host, start: true });
    expect(engine.provider).toBe("OrbStack");
    expect(host.calls).toContain("orb start");
    expect(host.logged).toBe("[claude-docker] starting OrbStack … ready\n");
  });

  test("a Linux docker with no daemon says to start the service", async () => {
    const host = fakeHost({ platform: "linux", path: ["docker"] });
    await expect(ensureEngine({ host, start: true })).rejects.toThrow(
      /systemctl start docker/,
    );
  });
});
