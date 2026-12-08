/**
 * The argument lists each engine needs, built as plain data.
 *
 * Docker and Apple's `container` accept many of the same `run` flags, but not
 * all of them, and the rest of their CLIs differ: Apple has no stdin build
 * context, a different image listing, and no seccomp option. Keeping every
 * argument list here, as pure functions, means the differences sit side by side
 * and can be tested without either engine installed.
 */

import type { Engine } from "./engine.js";

import {
  CONTAINER_HOME,
  CONTAINER_UID,
  MANAGED_SETTINGS,
  WORKDIR,
} from "./paths.js";

export interface Mount {
  /** A host path, or the name of an engine volume. */
  source: string;
  target: string;
  readOnly: boolean;
}

/** One container run, described without reference to an engine. */
export interface RunSpec {
  name: string;
  /** Allocate a terminal. Only when stdin is one. */
  tty: boolean;
  /** Mounts every run has. */
  mounts: Mount[];
  /** `KEY=value` pairs. */
  env: string[];
  /**
   * Mounts that depend on the configuration. Kept apart from `mounts` so the
   * Docker argument order stays as it was before Apple container was added.
   */
  optionalMounts: Mount[];
  /** Claude Code's sandbox is switched on in the settings file. */
  sandbox: boolean;
  image: string;
  /** The command and its arguments, after the image. */
  command: string[];
}

export interface EngineCommands {
  build(tag: string, marketplaceRef: string, context: string): string[];
  imageExists(tag: string): string[];
  listImages(): string[];
  /** Image references this tool built, from `listImages` output. */
  parseImages(stdout: string): string[];
  removeImages(tags: string[]): string[];
  run(spec: RunSpec): string[];
  volumeCreate(name: string): string[];
  volumeInspect(name: string): string[];
  volumeRemove(name: string): string[];
}

const volumeFlags = (mounts: Mount[]): string[] =>
  mounts.flatMap((mount) => [
    "--volume",
    `${mount.source}:${mount.target}${mount.readOnly ? ":ro" : ""}`,
  ]);

const envFlags = (env: string[]): string[] =>
  env.flatMap((pair) => ["--env", pair]);

export const DOCKER: EngineCommands = {
  // `-` reads the build context as a tar on stdin.
  build: (tag, ref, context) => [
    "build",
    "-t",
    tag,
    "--build-arg",
    `MARKETPLACE_REF=${ref}`,
    context,
  ],
  imageExists: (tag) => ["image", "inspect", tag, "--format", "{{.Id}}"],
  listImages: () => [
    "images",
    "claude-docker",
    "--format",
    "{{.Repository}}:{{.Tag}}",
  ],
  parseImages: (stdout) => stdout.split("\n").filter(Boolean),
  removeImages: (tags) => ["image", "rm", "-f", ...tags],
  run: (spec) => [
    "run",
    "--rm",
    "--interactive",
    // Only when there is a terminal to allocate. `docker run -t` fails outright
    // when stdin is a pipe, which is how this runs from a script or in CI.
    ...(spec.tty ? ["--tty"] : []),
    "--name",
    spec.name,
    ...volumeFlags(spec.mounts),
    ...envFlags(spec.env),
    ...volumeFlags(spec.optionalMounts),
    // Claude Code's sandbox uses bubblewrap, which needs to create a user
    // namespace. Docker's default seccomp profile blocks the syscalls that
    // takes, so a sandbox nested in a container cannot start without relaxing
    // it. Only done when the sandbox is actually switched on: it trades a
    // little of the outer boundary for the inner one, and that is only worth
    // it if the inner one exists.
    ...(spec.sandbox ? ["--security-opt", "seccomp=unconfined"] : []),
    spec.image,
    ...spec.command,
  ],
  volumeCreate: (name) => ["volume", "create", name],
  volumeInspect: (name) => ["volume", "inspect", name],
  volumeRemove: (name) => ["volume", "rm", name],
};

/**
 * Memory for an Apple container VM.
 *
 * Apple's default is 1 GiB per container, which a Claude Code session running
 * an install or a test suite can exceed. The VM only takes from the host what
 * the guest uses, so a higher ceiling costs nothing while idle. Memory the guest
 * frees is not handed back to macOS until the container stops (Apple's
 * technical overview), which matters little for one task per container.
 */
export const APPLE_MEMORY = "4g";

/** A file written into the config volume when it is prepared. */
export const VOLUME_MARKER = ".claude-docker-volume";

export const APPLE: EngineCommands = {
  // No stdin context: `container build` takes a directory, and fails when it
  // does not exist. The caller writes the context to a temporary directory.
  build: (tag, ref, context) => [
    "build",
    "-t",
    tag,
    "--build-arg",
    `MARKETPLACE_REF=${ref}`,
    context,
  ],
  imageExists: (tag) => ["image", "inspect", tag],
  // `--quiet` prints one reference per line, in the short form a tag was
  // given in. Infrastructure images (the builder, the init image) are left
  // out by `container` itself.
  listImages: () => ["image", "list", "--quiet"],
  parseImages: (stdout) =>
    stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^(?:[^\s]*\/)?claude-docker:[^/\s]+$/.test(line)),
  removeImages: (tags) => ["image", "delete", "--force", ...tags],
  // There is no `--security-opt` here, and none is needed. Apple container
  // applies no seccomp filter at all (apple/container#1915), so there is no
  // profile to relax for the sandbox. Whether bubblewrap can then start depends
  // on the guest kernel, which `preflightArgs` checks before the session.
  run: (spec) => [
    "run",
    "--rm",
    "--interactive",
    ...(spec.tty ? ["--tty"] : []),
    "--name",
    spec.name,
    "--memory",
    APPLE_MEMORY,
    ...volumeFlags(spec.mounts),
    ...envFlags(spec.env),
    ...volumeFlags(spec.optionalMounts),
    spec.image,
    ...spec.command,
  ],
  volumeCreate: (name) => ["volume", "create", name],
  volumeInspect: (name) => ["volume", "inspect", name],
  volumeRemove: (name) => ["volume", "delete", name],
};

/** The argument lists for an engine. */
export function commandsFor(engine: Pick<Engine, "name">): EngineCommands {
  return engine.name === "apple" ? APPLE : DOCKER;
}

/**
 * Prepare a new Apple container volume for the container user.
 *
 * A new named volume is an empty ext4 filesystem whose root is owned by root
 * with mode 0755 (reported on 1.5.0 in apple/container#729), so `claude` could
 * not write its login into it. Docker copies the image directory's ownership
 * into a new volume; Apple does not. One short run as root fixes the owner and
 * leaves a marker the preflight looks for.
 */
export function appleVolumeSetupArgs(volume: string, image: string): string[] {
  return [
    "run",
    "--rm",
    "--user",
    "root",
    "--volume",
    `${volume}:/mnt/config`,
    "--entrypoint",
    "/bin/sh",
    image,
    "-c",
    `touch /mnt/config/${VOLUME_MARKER} && chown -R ${CONTAINER_UID}:${CONTAINER_UID} /mnt/config`,
  ];
}

/**
 * Checks run as the container user, with the session's own mounts, before the
 * session starts. Each failed check prints one word.
 *
 * These cover what Apple container is known or suspected to do differently,
 * and what would otherwise fail late or silently:
 *
 * - Host folders are shared over virtiofs with no uid mapping
 *   (apple/container#165). If they appear owned by root, `claude` cannot write
 *   the checkout or read the 0600 key, and the clone fails partway in.
 * - A file mounted inside another mount can hide that mount
 *   (apple/container#2148). The marker shows the config volume is still there.
 * - With the sandbox on, Claude Code's fallback when bubblewrap cannot start is
 *   to warn once and run unsandboxed. Checking here turns that into an error.
 */
const PREFLIGHT = [
  `missing=""`,
  `[ -w ${WORKDIR} ] || missing="$missing work"`,
  `[ -r ${CONTAINER_HOME}/.ssh/id_key ] || missing="$missing key"`,
  `{ [ -f ${CONTAINER_HOME}/.claude/${VOLUME_MARKER} ] && [ -w ${CONTAINER_HOME}/.claude ]; } || missing="$missing config"`,
  `[ -r ${MANAGED_SETTINGS} ] || missing="$missing settings"`,
  `if [ "$1" = 1 ]; then bwrap --ro-bind / / --unshare-net true >/dev/null 2>&1 || missing="$missing sandbox"; fi`,
  `echo "preflight:$missing"`,
].join("\n");

/** Lists the running Apple containers, one name per line. */
export const APPLE_RUNNING = ["list", "--quiet"];

/**
 * Running session containers, from `APPLE_RUNNING` output.
 *
 * Apple container attaches a named volume to one VM at a time: its 0.4.1
 * release notes say a named volume cannot be read-write in more than one
 * running container. Every session mounts the config volume read-write, so a
 * second session cannot start while one of these is running.
 */
export function appleSessionsRunning(stdout: string): string[] {
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("claude-docker-"));
}

/**
 * The preflight run: the session's mounts, no env, the image's own user, and
 * the checks above in place of the entrypoint.
 */
export function applePreflightArgs(spec: RunSpec): string[] {
  return [
    "run",
    "--rm",
    "--name",
    `${spec.name}-preflight`,
    ...volumeFlags(spec.mounts),
    ...volumeFlags(spec.optionalMounts),
    "--entrypoint",
    "/bin/sh",
    spec.image,
    "-c",
    PREFLIGHT,
    "preflight",
    spec.sandbox ? "1" : "0",
  ];
}

/** What each failed check means, and what to do about it. */
const GAPS: Record<string, string> = {
  work:
    `The container user cannot write the checkout at ${WORKDIR}.\n` +
    `  Apple container shares host folders over virtiofs with no uid mapping\n` +
    `  (apple/container#165), so they can appear owned by root inside the VM.\n` +
    `  Workaround: run this task with --engine docker.`,
  key:
    `The container user cannot read the SSH key.\n` +
    `  The key is mode 0600, and over virtiofs it can appear owned by root\n` +
    `  (apple/container#165). Loosening the key's mode on the host is not a fix:\n` +
    `  it would let other local users read it.\n` +
    `  Workaround: run this task with --engine docker.`,
  config:
    `The config volume is missing its marker or is not writable.\n` +
    `  Either it was created outside claude-docker, or a file mounted inside it\n` +
    `  hid it (apple/container#2148).\n` +
    `  Workaround: \`container volume delete claude-docker-config\` and run again;\n` +
    `  if it repeats, use --engine docker.`,
  settings:
    `The managed settings file is not readable inside the container, so the\n` +
    `  permission rules would not apply. Workaround: --engine docker.`,
  sandbox:
    `sandbox.enabled is true, but bubblewrap cannot start in this VM's kernel.\n` +
    `  Claude Code would warn once and then run without the sandbox.\n` +
    `  Workaround: turn the sandbox off with \`claude-docker --config\`, or use\n` +
    `  --engine docker.`,
};

/**
 * Turn preflight output into messages. Undefined when the output does not
 * carry a result line, which means the check itself did not run.
 */
export function preflightGaps(stdout: string): string[] | undefined {
  const line = stdout
    .split("\n")
    .reverse()
    .find((candidate) => candidate.startsWith("preflight:"));
  if (line === undefined) return undefined;
  return line
    .slice("preflight:".length)
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => GAPS[word] ?? `Unknown preflight result: ${word}`);
}
