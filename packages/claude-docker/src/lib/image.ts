/**
 * The container image, and the entrypoint that fills it with a repo.
 *
 * Both live here as strings rather than as files on disk, because the package
 * is published as a single bundled `dist/cli.js` — anything shipped alongside
 * it would have to be found at runtime, and a published CLI has no reliable
 * idea where it was installed.
 *
 * The image is tagged with a hash of its own definition, so changing anything
 * below produces a new tag and the next run rebuilds. No `--rebuild` needed to
 * pick up an edit, and no stale image silently in use.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { commandsFor } from "./commands.js";
import { capture, type Engine, run, UserError } from "./engine.js";
import {
  CONTAINER_HOME,
  CONTAINER_UID,
  CONTAINER_USER,
  CONTAINER_VAULT,
  MANAGED_DIR,
  WORKDIR,
} from "./paths.js";

export {
  CONTAINER_HOME,
  CONTAINER_UID,
  CONTAINER_USER,
  CONTAINER_VAULT,
  MANAGED_DIR,
  MANAGED_SETTINGS,
  WORKDIR,
} from "./paths.js";

/**
 * The plugin marketplace, cloned into the image at build time.
 *
 * Baked rather than fetched at start: a containerised task is often
 * unattended, and a start that depends on a network round trip is a start that
 * can hang. Root-owned, so the agent cannot rewrite the skills it is running
 * under.
 *
 * It is a snapshot, and `--rebuild` is how it moves forward. The commit is not
 * part of the image tag, so a marketplace change does not rebuild on its own —
 * see `marketplaceRef` for why the rebuild has to be told which commit it is
 * fetching rather than being left to say "main".
 */
export const MARKETPLACE_REPO = "https://github.com/lekman/ai-toolkit.git";
export const MARKETPLACE_NAME = "ai-toolkit";
export const MARKETPLACE_DIR = "/opt/ai-toolkit";

/**
 * Clone on first run, then hand over to Claude Code.
 *
 * The clone happens here rather than on the host so that nothing outside the
 * container ever needs the dedicated key, and so the working copy is built
 * from the remote rather than copied out of your own checkout — no local
 * branches, no stashes, no untracked files come along.
 */
const ENTRYPOINT = `#!/usr/bin/env bash
set -euo pipefail

: "\${CD_REPO:?no repository given}"
: "\${CD_BRANCH:?no branch given}"

export GIT_SSH_COMMAND="ssh -i ${CONTAINER_HOME}/.ssh/id_key -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes"

git config --global user.name "\${CD_GIT_NAME}"
git config --global user.email "\${CD_GIT_EMAIL}"
git config --global --add safe.directory ${WORKDIR}

if [ ! -d "${WORKDIR}/.git" ]; then
  echo "[claude-docker] cloning \${CD_REPO}"
  # A blobless clone keeps full history for log and blame while skipping file
  # contents until something asks for them. Much faster on a large repo, and
  # unlike --depth it does not break rebasing or pushing.
  git clone --filter=blob:none --origin origin "\${CD_REPO}" "${WORKDIR}"
  cd "${WORKDIR}"
  if git show-ref --verify --quiet "refs/remotes/origin/\${CD_BRANCH}"; then
    echo "[claude-docker] checking out existing branch \${CD_BRANCH}"
    git checkout -q "\${CD_BRANCH}"
  else
    echo "[claude-docker] creating branch \${CD_BRANCH} from \${CD_BASE}"
    git checkout -q -b "\${CD_BRANCH}" "origin/\${CD_BASE}"
  fi
else
  cd "${WORKDIR}"
fi

# Skills from the marketplace baked into the image at ${MARKETPLACE_DIR}.
#
# Registered from that local directory rather than from GitHub, so this needs
# no network and cannot stall a start. Both commands write into the config
# volume, so they are a first-run cost per volume rather than per session —
# they are still run every time because they are idempotent and a volume
# created by an older version would otherwise never catch up.
if [ -d "${MARKETPLACE_DIR}" ] && [ -n "\${CD_PLUGINS:-}" ]; then
  claude plugin marketplace add "${MARKETPLACE_DIR}" >/dev/null 2>&1 || true
  IFS=',' read -ra plugins <<< "\${CD_PLUGINS}"
  for plugin in "\${plugins[@]}"; do
    [ -z "\${plugin}" ] && continue
    claude plugin install "\${plugin}@${MARKETPLACE_NAME}" >/dev/null 2>&1 \\
      || echo "[claude-docker] could not install \${plugin}@${MARKETPLACE_NAME}" >&2
  done
fi

exec "$@"
`;

/**
 * Blocks what a tool-scoped deny rule cannot see.
 *
 * `Write(//**\/.claude/**)` stops the Write and Edit tools. It does nothing
 * about `echo x > .claude/settings.local.json`, because that is a Bash call.
 * This closes the shell half: a PreToolUse hook exiting 2 stops the call before
 * permission rules are even evaluated.
 *
 * It is deliberately not the guarantee. Shell is not reliably parseable, and a
 * determined path through `python -c`, base64, or a script written elsewhere
 * and then run will get past it. The managed settings file is the control that
 * holds; this catches the ordinary case early, where the error can be useful.
 *
 * `jq` is baked into the image on purpose. A guard that shells out to a runtime
 * fails open when the runtime is missing, so the runtime is guaranteed here
 * rather than assumed.
 */
const GUARD = `#!/usr/bin/env bash
set -uo pipefail

payload="$(cat)"
command="$(printf '%s' "$payload" | jq -r '.tool_input.command // empty')"
[ -z "$command" ] && exit 0

# Writes into any .claude directory. The managed settings file is mounted
# read-only, but a project-level settings.local.json would still be read.
if printf '%s' "$command" | grep -Eq '(^|[^[:alnum:]_-])\\.claude/'; then
  if printf '%s' "$command" | grep -Eq '>>?[[:space:]]*[^|;&]*\\.claude/|tee[[:space:]]|sed[[:space:]]+-i|cp[[:space:]]|mv[[:space:]]|install[[:space:]]|truncate[[:space:]]|dd[[:space:]]'; then
    echo "claude-docker: writing inside .claude is blocked. Permission rules and hooks come from the managed settings file on the host; edit it with \\\`claude-docker --config\\\`." >&2
    exit 2
  fi
fi

# Pushing to the branch this task was cut from. The task branch is the unit of
# work; the base branch is updated by review, not by the agent.
if printf '%s' "$command" | grep -Eq '(^|[^[:alnum:]_-])git([[:space:]]+-[^[:space:]]+)*[[:space:]]+push'; then
  for protected in "\${CD_BASE:-main}" main master; do
    if printf '%s' "$command" | grep -Eq "[[:space:]:]\${protected}([[:space:]]|$)"; then
      echo "claude-docker: pushing to \${protected} is blocked. Push \${CD_BRANCH:-the task branch} and open a pull request." >&2
      exit 2
    fi
  done
fi

exit 0
`;

/**
 * Debian rather than Alpine: Claude Code and much of what an agent reaches for
 * assume glibc, and a musl surprise mid-session is a poor trade for a smaller
 * image.
 *
 * The non-root user is what makes the managed settings file a boundary rather
 * than a suggestion. `/etc/claude-code` is owned by root and the agent runs as
 * `claude`, so the file that disables bypass mode and pins the permission rules
 * cannot be edited from inside, whatever the model decides to run.
 */
const DOCKERFILE = `FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \\
      ca-certificates \\
      curl \\
      git \\
      gnupg \\
      jq \\
      less \\
      openssh-client \\
      procps \\
      ripgrep \\
      unzip \\
      bubblewrap \\
      socat \\
    && rm -rf /var/lib/apt/lists/*

# The sandbox runtime supplies the seccomp filter that blocks Unix domain
# sockets. Optional, but without it the sandbox's isolation is weaker in exactly
# the place that matters here — a reachable docker socket is a way out.
RUN npm install -g @anthropic-ai/claude-code @anthropic-ai/sandbox-runtime \\
    && npm cache clean --force

# Baked in so a first clone never stops on an interactive host-key prompt,
# which in a non-interactive container reads as a hang.
RUN mkdir -p /etc/ssh && ssh-keyscan -t rsa,ecdsa,ed25519 github.com > /etc/ssh/ssh_known_hosts 2>/dev/null

# The plugin marketplace, fetched at one commit. Public repo, so no key is
# needed and nothing of yours is embedded. Root-owned: the agent reads the
# skills it runs under and cannot rewrite them.
#
# The commit is a build argument, and it appears in this RUN line, so the layer
# cache breaks exactly when the marketplace moves. A plain \`git clone\` here
# does not: its command text never changes, so docker reuses the cached layer
# and a rebuild silently ships the marketplace as it was on the day the layer
# was first written — a build that reports success having changed nothing.
ARG MARKETPLACE_REF=main
RUN mkdir -p ${MARKETPLACE_DIR} \\
    && git -C ${MARKETPLACE_DIR} init -q \\
    && git -C ${MARKETPLACE_DIR} remote add origin ${MARKETPLACE_REPO} \\
    && git -C ${MARKETPLACE_DIR} fetch -q --depth 1 origin "\${MARKETPLACE_REF}" \\
    && git -C ${MARKETPLACE_DIR} checkout -q FETCH_HEAD \\
    && git -C ${MARKETPLACE_DIR} rev-parse HEAD > ${MARKETPLACE_DIR}/.baked-ref \\
    && chmod -R a-w ${MARKETPLACE_DIR}

RUN useradd --create-home --uid ${CONTAINER_UID} --shell /bin/bash ${CONTAINER_USER} \\
    && mkdir -p ${WORKDIR} ${CONTAINER_HOME}/.claude ${CONTAINER_VAULT} \\
    && chown -R ${CONTAINER_USER}:${CONTAINER_USER} ${WORKDIR} ${CONTAINER_HOME}

# The managed settings mount point. Root-owned and not writable by ${CONTAINER_USER},
# so the permission rules, the hook allowlist, and the bypass-mode block cannot
# be altered from inside the container.
RUN mkdir -p ${MANAGED_DIR} && chmod 0755 ${MANAGED_DIR}

COPY entrypoint.sh /usr/local/bin/claude-docker-entrypoint
COPY guard.sh /usr/local/bin/claude-docker-guard
RUN chmod 0755 /usr/local/bin/claude-docker-entrypoint /usr/local/bin/claude-docker-guard

USER ${CONTAINER_USER}
WORKDIR ${WORKDIR}
ENV CLAUDE_CODE_DISABLE_AUTOUPDATER=1
ENTRYPOINT ["/usr/local/bin/claude-docker-entrypoint"]
`;

/** Tag derived from the definition, so an edit here invalidates the build. */
export function imageTag(): string {
  const hash = createHash("sha256")
    .update(DOCKERFILE)
    .update(ENTRYPOINT)
    .update(GUARD)
    .digest("hex")
    .slice(0, 12);
  return `claude-docker:${hash}`;
}

/**
 * The marketplace commit to bake in: the remote's current default branch head.
 *
 * Resolved on the host rather than left to `main` inside the build, because the
 * value has to *change* for docker to rediscover that the clone layer is stale.
 * Only called when a build is already happening, so it adds no round trip to an
 * ordinary launch.
 *
 * Falls back to the branch name when the remote cannot be reached. The build
 * then still works and still pins to whatever `main` is at that moment; it just
 * loses the cache-busting property, which is no worse than not asking.
 */
export function marketplaceRef(): string {
  const result = spawnSync("git", ["ls-remote", MARKETPLACE_REPO, "HEAD"], {
    encoding: "utf8",
    timeout: 20_000,
  });
  const sha = result.stdout?.trim().split(/\s+/)[0];
  return sha && /^[0-9a-f]{40}$/.test(sha) ? sha : "main";
}

/** Is the tagged image already built? */
export function imageExists(engine: Engine, tag: string): boolean {
  return (
    capture(engine.cli, commandsFor(engine).imageExists(tag)) !== undefined
  );
}

/** The files the build needs, in the order they go into the context. */
function contextFiles(): TarEntry[] {
  return [
    { name: "Dockerfile", body: DOCKERFILE, mode: 0o644 },
    { name: "entrypoint.sh", body: ENTRYPOINT, mode: 0o755 },
    { name: "guard.sh", body: GUARD, mode: 0o755 },
  ];
}

/**
 * Build the image.
 *
 * Docker reads the context as a tar on stdin, which avoids writing a build
 * directory anywhere on the host. Apple container only takes a directory, so
 * for it the same three files go into a private temporary directory that is
 * removed once the build ends, whether it passed or not.
 */
export async function buildImage(engine: Engine, tag: string): Promise<void> {
  console.error(`[claude-docker] building ${tag} (first run takes a minute)`);

  const ref = marketplaceRef();
  console.error(
    `[claude-docker] marketplace at ${ref === "main" ? "main (remote unreachable, cache may hold)" : ref.slice(0, 12)}`,
  );

  const commands = commandsFor(engine);
  let status: null | number;
  if (engine.name === "docker") {
    // A minimal uncompressed tar, written by hand: two small files do not
    // justify a dependency, and this keeps the published bundle free of one.
    status = spawnSync(engine.cli, commands.build(tag, ref, "-"), {
      input: tar(contextFiles()),
      stdio: ["pipe", "inherit", "inherit"],
      timeout: 900_000,
    }).status;
  } else {
    const dir = mkdtempSync(join(tmpdir(), "claude-docker-build-"));
    try {
      for (const file of contextFiles()) {
        writeFileSync(join(dir, file.name), file.body, { mode: file.mode });
      }
      status = spawnSync(engine.cli, commands.build(tag, ref, dir), {
        stdio: "inherit",
        timeout: 900_000,
      }).status;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  if (status !== 0) {
    throw new UserError(
      `Building the image failed.\nRerun with --rebuild once the cause is fixed.` +
        (engine.name === "apple"
          ? `\n\nApple container 1.7.1 starts its builder with Rosetta even for arm64\n` +
            `builds (apple/container#2550). If the error says "Rosetta is not\n` +
            `installed", install it with:\n` +
            `  softwareupdate --install-rosetta --agree-to-license`
          : ""),
    );
  }
}

/** Remove every image this tool has built. Used by --clean. */
export async function pruneImages(engine: Engine): Promise<number> {
  const commands = commandsFor(engine);
  const listed = capture(engine.cli, commands.listImages());
  const tags = commands.parseImages(listed ?? "");
  if (tags.length === 0) return 0;
  await run(engine.cli, commands.removeImages(tags));
  return tags.length;
}

interface TarEntry {
  name: string;
  body: string;
  mode: number;
}

/** A ustar archive holding a handful of small text files. */
function tar(entries: TarEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.body, "utf8");
    const header = Buffer.alloc(512);

    const write = (value: string, offset: number, length: number): void => {
      header.write(value.slice(0, length - 1), offset, "ascii");
    };
    const octal = (value: number, offset: number, length: number): void => {
      write(value.toString(8).padStart(length - 1, "0"), offset, length);
    };

    write(entry.name, 0, 100);
    octal(entry.mode, 100, 8);
    octal(0, 108, 8); // uid
    octal(0, 116, 8); // gid
    octal(body.length, 124, 12);
    octal(0, 136, 12); // mtime: fixed, so the same input builds the same context
    header.write("0", 156, "ascii"); // regular file
    // Magic and version are separate fields with a NUL between them, and
    // are written separately so no NUL byte has to sit in this source file
    // — one embedded here makes git treat the whole file as binary.
    header.write("ustar", 257, "ascii");
    header.write("00", 263, "ascii");

    // The checksum is computed with its own field read as spaces, then written
    // back into that field. Order matters.
    header.write(" ".repeat(8), 148, "ascii");
    let sum = 0;
    for (const byte of header) sum += byte;
    write(sum.toString(8).padStart(6, "0"), 148, 8);
    header.write("\0 ", 154, "ascii");

    blocks.push(header, body);
    const padding = (512 - (body.length % 512)) % 512;
    if (padding) blocks.push(Buffer.alloc(padding));
  }
  // Two empty blocks end the archive.
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}
