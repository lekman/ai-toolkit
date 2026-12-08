import { describe, expect, test } from "bun:test";

import {
  APPLE,
  APPLE_MEMORY,
  APPLE_RUNNING,
  applePreflightArgs,
  appleSessionsRunning,
  appleVolumeSetupArgs,
  commandsFor,
  DOCKER,
  preflightGaps,
} from "../src/lib/commands.ts";
import { imageTag } from "../src/lib/image.ts";
import {
  MEMORY_FILE,
  runArgs,
  type RunOptions,
  runSpec,
  SETTINGS_FILE,
} from "../src/lib/session.ts";

// The run reads both of these from the process. Fixed here so the result does
// not depend on whether the tests run in a terminal.
Object.defineProperty(process.stdin, "isTTY", {
  configurable: true,
  value: undefined,
});
delete process.env.CLAUDE_DOCKER_PLUGINS;

const session = {
  task: "PROJ-1",
  slug: "PROJ-1",
  dir: "/s/acme-api/PROJ-1",
  container: "claude-docker-acme-api-PROJ-1",
  repo: "git@github.com:acme/api.git",
  base: "main",
};

const everything: RunOptions = {
  session,
  image: "claude-docker:abc",
  keyPath: "/k/id",
  gitName: "n",
  gitEmail: "e",
  sandbox: true,
  standards: "/std",
  vault: "/v",
  vaultWrite: false,
  obsidianConfig: "/o.json",
  shell: false,
  passthrough: ["--model", "opus"],
};

const bare: RunOptions = {
  session,
  image: "claude-docker:abc",
  keyPath: "/k/id",
  gitName: "n",
  gitEmail: "e",
  sandbox: false,
  vault: "/v",
  vaultWrite: true,
  shell: true,
  passthrough: [],
};

const coreVolumes = [
  "--volume",
  "/s/acme-api/PROJ-1:/work",
  "--volume",
  "/k/id:/home/claude/.ssh/id_key:ro",
  "--volume",
  "claude-docker-config:/home/claude/.claude",
  "--volume",
  `${SETTINGS_FILE}:/etc/claude-code/managed-settings.json:ro`,
  "--volume",
  `${MEMORY_FILE}:/home/claude/.claude/CLAUDE.md:ro`,
];

const env = [
  "--env",
  "CD_REPO=git@github.com:acme/api.git",
  "--env",
  "CD_BRANCH=PROJ-1",
  "--env",
  "CD_BASE=main",
  "--env",
  "CD_GIT_NAME=n",
  "--env",
  "CD_GIT_EMAIL=e",
  "--env",
  "CD_PLUGINS=git,wrap,obsidian,planner",
];

// Captured from `runArgs` before the engine abstraction was added. The Docker
// path must produce exactly these lists.
describe("docker run arguments are unchanged", () => {
  test("with every option", () => {
    expect(runArgs(everything)).toEqual([
      "run",
      "--rm",
      "--interactive",
      "--name",
      "claude-docker-acme-api-PROJ-1",
      ...coreVolumes,
      ...env,
      "--volume",
      "/std:/home/claude/.claude/standards:ro",
      "--volume",
      "/v:/home/claude/vault:ro",
      "--volume",
      "/o.json:/home/claude/.claude/obsidian.json:ro",
      "--security-opt",
      "seccomp=unconfined",
      "claude-docker:abc",
      "claude",
      "--remote-control",
      "@docker PROJ-1",
      "--model",
      "opus",
    ]);
  });

  test("shell, writable vault, no sandbox", () => {
    expect(runArgs(bare)).toEqual([
      "run",
      "--rm",
      "--interactive",
      "--name",
      "claude-docker-acme-api-PROJ-1",
      ...coreVolumes,
      ...env,
      "--volume",
      "/v:/home/claude/vault",
      "claude-docker:abc",
      "bash",
      "-l",
    ]);
  });

  test("a terminal adds --tty after --interactive", () => {
    const args = DOCKER.run({ ...runSpec(bare), tty: true });
    expect(args.slice(0, 4)).toEqual(["run", "--rm", "--interactive", "--tty"]);
  });

  test("the image definition, and so its tag, is unchanged", () => {
    expect(imageTag()).toBe("claude-docker:bdd7dc947ed5");
  });
});

describe("docker commands", () => {
  test("build reads the context from stdin", () => {
    expect(DOCKER.build("claude-docker:t", "abc", "-")).toEqual([
      "build",
      "-t",
      "claude-docker:t",
      "--build-arg",
      "MARKETPLACE_REF=abc",
      "-",
    ]);
  });

  test("images, volumes", () => {
    expect(DOCKER.imageExists("t")).toEqual([
      "image",
      "inspect",
      "t",
      "--format",
      "{{.Id}}",
    ]);
    expect(DOCKER.listImages()).toEqual([
      "images",
      "claude-docker",
      "--format",
      "{{.Repository}}:{{.Tag}}",
    ]);
    expect(DOCKER.parseImages("claude-docker:a\nclaude-docker:b\n")).toEqual([
      "claude-docker:a",
      "claude-docker:b",
    ]);
    expect(DOCKER.removeImages(["a", "b"])).toEqual([
      "image",
      "rm",
      "-f",
      "a",
      "b",
    ]);
    expect(DOCKER.volumeInspect("v")).toEqual(["volume", "inspect", "v"]);
    expect(DOCKER.volumeCreate("v")).toEqual(["volume", "create", "v"]);
    expect(DOCKER.volumeRemove("v")).toEqual(["volume", "rm", "v"]);
  });

  test("commandsFor picks by engine name", () => {
    expect(commandsFor({ name: "docker" })).toBe(DOCKER);
    expect(commandsFor({ name: "apple" })).toBe(APPLE);
  });
});

describe("apple container commands", () => {
  test("run uses the same mounts and env, plus memory", () => {
    expect(APPLE.run(runSpec(bare))).toEqual([
      "run",
      "--rm",
      "--interactive",
      "--name",
      "claude-docker-acme-api-PROJ-1",
      "--memory",
      APPLE_MEMORY,
      ...coreVolumes,
      ...env,
      "--volume",
      "/v:/home/claude/vault",
      "claude-docker:abc",
      "bash",
      "-l",
    ]);
  });

  test("the sandbox adds no seccomp option", () => {
    const args = APPLE.run(runSpec(everything));
    expect(args).not.toContain("--security-opt");
    expect(args).not.toContain("seccomp=unconfined");
    expect(args.slice(-5)).toEqual([
      "claude",
      "--remote-control",
      "@docker PROJ-1",
      "--model",
      "opus",
    ]);
  });

  test("build takes a directory", () => {
    expect(APPLE.build("claude-docker:t", "abc", "/tmp/ctx")).toEqual([
      "build",
      "-t",
      "claude-docker:t",
      "--build-arg",
      "MARKETPLACE_REF=abc",
      "/tmp/ctx",
    ]);
  });

  test("images and volumes", () => {
    expect(APPLE.imageExists("t")).toEqual(["image", "inspect", "t"]);
    expect(APPLE.listImages()).toEqual(["image", "list", "--quiet"]);
    expect(APPLE.removeImages(["a"])).toEqual([
      "image",
      "delete",
      "--force",
      "a",
    ]);
    expect(APPLE.volumeInspect("v")).toEqual(["volume", "inspect", "v"]);
    expect(APPLE.volumeCreate("v")).toEqual(["volume", "create", "v"]);
    expect(APPLE.volumeRemove("v")).toEqual(["volume", "delete", "v"]);
  });

  test("image list keeps only this tool's images", () => {
    expect(
      APPLE.parseImages(
        [
          "alpine:latest",
          "claude-docker:bdd7dc947ed5",
          "docker.io/library/claude-docker:0123456789ab",
          "my-claude-docker:x",
          "claude-docker-extra:y",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      "claude-docker:bdd7dc947ed5",
      "docker.io/library/claude-docker:0123456789ab",
    ]);
  });

  test("volume setup runs as root and leaves a marker", () => {
    const args = appleVolumeSetupArgs("claude-docker-config", "img");
    expect(args.slice(0, 9)).toEqual([
      "run",
      "--rm",
      "--user",
      "root",
      "--volume",
      "claude-docker-config:/mnt/config",
      "--entrypoint",
      "/bin/sh",
      "img",
    ]);
    expect(args[10]).toContain("touch /mnt/config/.claude-docker-volume");
    expect(args[10]).toContain("chown -R 1001:1001 /mnt/config");
  });

  test("preflight runs the session's mounts without env, as the image user", () => {
    const args = applePreflightArgs(runSpec(everything));
    expect(args).not.toContain("--env");
    expect(args).not.toContain("--user");
    expect(args).toContain("claude-docker-acme-api-PROJ-1-preflight");
    expect(args).toContain("/s/acme-api/PROJ-1:/work");
    expect(args).toContain("/o.json:/home/claude/.claude/obsidian.json:ro");
    expect(args.slice(-2)).toEqual(["preflight", "1"]);
    expect(applePreflightArgs(runSpec(bare)).at(-1)).toBe("0");
  });
});

describe("concurrent Apple sessions", () => {
  test("running session containers are found by name", () => {
    expect(APPLE_RUNNING).toEqual(["list", "--quiet"]);
    expect(
      appleSessionsRunning("buildkit\nclaude-docker-acme-api-PROJ-1\nweb\n"),
    ).toEqual(["claude-docker-acme-api-PROJ-1"]);
    expect(appleSessionsRunning("")).toEqual([]);
  });
});

describe("preflight results", () => {
  test("no failed checks", () => {
    expect(preflightGaps("preflight:\n")).toEqual([]);
  });

  test("each failed check names the gap and the workaround", () => {
    const gaps = preflightGaps("noise\npreflight: work key sandbox\n");
    expect(gaps).toHaveLength(3);
    expect(gaps?.[0]).toContain("apple/container#165");
    expect(gaps?.[0]).toContain("--engine docker");
    expect(gaps?.[1]).toContain("cannot read the SSH key");
    expect(gaps?.[2]).toContain("bubblewrap cannot start");
  });

  test("no result line means the check did not run", () => {
    expect(preflightGaps("")).toBeUndefined();
  });
});
