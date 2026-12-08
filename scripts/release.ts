/**
 * Release script: build, assemble, verify, publish — for every workspace
 * package whose local version is ahead of the npm registry.
 *
 * Packages whose local version matches the registry are skipped, so a release
 * run only touches what actually changed, and a second run publishes nothing.
 *
 * It runs in two places, with the same build and checks in both.
 *
 * On a maintainer's machine, authentication is browser-based (`npm login`),
 * so no token is ever written into the repo or the environment. npm revoked
 * classic tokens in early 2026 and write-enabled granular tokens now expire in
 * days, which makes a long-lived local token both unavailable and a bad idea.
 *
 *   bun run release              # publish outdated packages to latest
 *   bun run release --dry-run    # do everything except the publish call
 *   bun run release --tag next   # publish under a different dist-tag
 *   bun run release --otp 123456 # pass a 2FA code non-interactively
 *
 * In GitHub Actions (.github/workflows/cd.yml), npm trusted publishing
 * authenticates with a short-lived OIDC token and attaches provenance by
 * itself. Nothing asks a question, and no token or one-time password is used.
 *
 *   bun run release --ci --paths '["packages/biome-config"]'
 *   bun run release --ci --dry-run   # try the CI mode on a laptop
 *
 * `--paths` takes release-please's `paths_released` output and limits the run
 * to those packages. In CI a package that fails to build or publish is
 * reported, the others still publish, and the run then exits non-zero.
 */

import { spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { basename, join, relative } from "node:path";
import { createInterface } from "node:readline/promises";

const repoRoot = join(import.meta.dir, "..");
const packagesDir = join(repoRoot, "packages");

/** Minimum versions npm documents for trusted publishing. */
export const TRUSTED_PUBLISHING_MINIMUM = { node: "22.14.0", npm: "11.5.1" };

/** Parsed command-line options. */
export interface Options {
  ci: boolean;
  distTag: string;
  dryRun: boolean;
  otp?: string;
  /** Repo-relative package folders to limit the run to. CI mode only. */
  paths?: string[];
}

/** One publishable workspace package. */
export interface Pkg {
  dir: string;
  name: string;
  version: string;
  /** True when the package ships a CLI in dist/cli.js; false for a config package. */
  cli: boolean;
}

/** The outcome for one package in a CI run. */
export interface Result {
  name: string;
  version: string;
  outcome: "published" | "failed" | "would publish";
  detail?: string;
}

/**
 * Parse the command line. Throws on an unknown argument or on a combination
 * that the chosen mode does not allow.
 */
export function parseArgs(argv: string[]): Options {
  const opts: Options = { ci: false, distTag: "latest", dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--ci") opts.ci = true;
    else if (arg === "--tag") opts.distTag = argv[++i] ?? "latest";
    else if (arg === "--otp") opts.otp = argv[++i];
    else if (arg === "--paths") opts.paths = parsePaths(argv[++i]);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (opts.ci && opts.otp !== undefined) {
    throw new Error(
      "--otp does not apply with --ci: trusted publishing needs no one-time password.",
    );
  }
  if (!opts.ci && opts.paths !== undefined) {
    throw new Error("--paths applies only with --ci.");
  }
  return opts;
}

function parsePaths(raw: string | undefined): string[] {
  if (raw === undefined) throw new Error("--paths needs a JSON array.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`--paths is not valid JSON: ${raw}`);
  }
  if (
    !Array.isArray(parsed) ||
    !parsed.every((p): p is string => typeof p === "string")
  ) {
    throw new Error(`--paths must be a JSON array of strings: ${raw}`);
  }
  return parsed.map((p) => p.replace(/\/+$/, ""));
}

const step = (msg: string) => console.log(`\x1b[34m==>\x1b[0m ${msg}`);
const warn = (msg: string) => console.warn(`\x1b[33mwarn:\x1b[0m ${msg}`);

function fail(msg: string): never {
  console.error(`\x1b[31merror:\x1b[0m ${msg}`);
  process.exit(1);
}

/** Write a GitHub Actions error annotation. Newlines are escaped as the format requires. */
function annotate(title: string, msg: string): void {
  const escape = (s: string) =>
    s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  console.log(`::error title=${escape(title)}::${escape(msg)}`);
}

function capture(cmd: string, args: string[], cwd = repoRoot) {
  const r = spawnSync(cmd, args, { encoding: "utf8", cwd });
  return {
    code: r.status ?? 1,
    out: (r.stdout ?? "").trim(),
    err: (r.stderr ?? "").trim(),
  };
}

function stream(cmd: string, args: string[], cwd = repoRoot): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "inherit", cwd });
    child.on("close", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
}

async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return answer.trim().toLowerCase();
}

/** Numeric semver comparison. A leading `v` and prerelease suffixes are ignored. */
export function semverGt(a: string, b: string): boolean {
  const parse = (v: string) =>
    v.replace(/^v/, "").split("-")[0]!.split(".").map(Number);
  const [pa, pb] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

/**
 * Keep the packages whose folder is in `paths`, and return the paths that match
 * no publishable package so the caller can say why they were not published.
 * With no `paths`, every package is kept.
 */
export function selectByPaths(
  pkgs: Pkg[],
  paths: string[] | undefined,
  root: string = repoRoot,
): { selected: Pkg[]; unmatched: string[] } {
  if (paths === undefined) return { selected: pkgs, unmatched: [] };
  const known = new Set(pkgs.map((p) => relative(root, p.dir)));
  return {
    selected: pkgs.filter((p) => paths.includes(relative(root, p.dir))),
    unmatched: paths.filter((p) => !known.has(p)),
  };
}

/** The parts of .github/release-config.json that name a release tag. */
export interface ReleaseConfig {
  "include-component-in-tag"?: boolean;
  "include-v-in-tag"?: boolean;
  "tag-separator"?: string;
  packages: Record<string, { component?: string }>;
}

/**
 * The tag Release Please gives a package's release, for example
 * `biome-config@v0.2.0`. Throws when the config does not list the path.
 */
export function releaseTag(
  path: string,
  version: string,
  config: ReleaseConfig,
): string {
  const entry = config.packages[path];
  if (!entry) throw new Error(`${path} is not in the Release Please config.`);
  const v = config["include-v-in-tag"] === false ? "" : "v";
  if (config["include-component-in-tag"] === false) return `${v}${version}`;
  const component = entry.component ?? basename(path);
  return `${component}${config["tag-separator"] ?? "-"}${v}${version}`;
}

/**
 * List what stops npm trusted publishing from working here. An empty list
 * means nothing does. A dry run does not need the OIDC token.
 */
export function ciPreflight(
  versions: { node: string; npm: string },
  env: Record<string, string | undefined>,
  dryRun: boolean,
): string[] {
  const problems: string[] = [];
  const min = TRUSTED_PUBLISHING_MINIMUM;
  if (semverGt(min.node, versions.node)) {
    problems.push(
      `Node ${versions.node} is older than ${min.node}, the minimum for npm trusted publishing.`,
    );
  }
  if (semverGt(min.npm, versions.npm)) {
    problems.push(
      `npm ${versions.npm} is older than ${min.npm}, the minimum for npm trusted publishing.`,
    );
  }
  if (!dryRun && !env.ACTIONS_ID_TOKEN_REQUEST_URL) {
    problems.push(
      "No OIDC token is available. The publish job needs `permissions: id-token: write` and a GitHub-hosted runner.",
    );
  }
  return problems;
}

/**
 * The message for a package whose publish failed in CI. On a package's first
 * CI publish the usual cause is a trusted publisher that is missing or does
 * not match this workflow, so the message names the values to enter.
 */
export function trustedPublisherHint(
  name: string,
  env: Record<string, string | undefined>,
): string {
  const repo = env.GITHUB_REPOSITORY ?? "lekman/ai-toolkit";
  // GITHUB_WORKFLOW_REF is "<owner>/<repo>/.github/workflows/<file>@<ref>".
  const workflow = env.GITHUB_WORKFLOW_REF
    ? basename(env.GITHUB_WORKFLOW_REF.split("@")[0]!)
    : "cd.yml";
  return [
    `npm publish failed for ${name}.`,
    `If this is its first publish from CI, open https://www.npmjs.com/package/${name}, then Settings, and add a Trusted Publisher:`,
    `GitHub Actions, repository ${repo}, workflow ${workflow}, no environment, with "npm publish" allowed.`,
    "A trusted publisher that has not published within 2 days of being created expires. Delete it and add it again.",
  ].join(" ");
}

/** A Markdown table of CI results for the GitHub job summary. */
export function summaryMarkdown(results: Result[]): string {
  if (results.length === 0)
    return "### npm publish\n\nNothing to publish. Every released package is already on the registry.\n";
  // Escape backslashes first, so an escaped pipe cannot be undone by the input.
  const cell = (s: string) =>
    s.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  return [
    "### npm publish",
    "",
    "| Package | Result | Detail |",
    "| ------- | ------ | ------ |",
    ...results.map(
      (r) =>
        `| \`${r.name}@${r.version}\` | ${r.outcome} | ${cell(r.detail ?? "")} |`,
    ),
    "",
  ].join("\n");
}

/**
 * Publish each package in turn. With `stopOnFailure` the first failure ends
 * the run, which is the laptop behaviour. Without it every package is tried.
 */
export async function publishEach(
  pkgs: Pkg[],
  publishOne: (pkg: Pkg) => Promise<number>,
  stopOnFailure: boolean,
): Promise<{ failed: Pkg[]; published: Pkg[] }> {
  const published: Pkg[] = [];
  const failed: Pkg[] = [];
  for (const pkg of pkgs) {
    if ((await publishOne(pkg)) === 0) {
      published.push(pkg);
      continue;
    }
    failed.push(pkg);
    if (stopOnFailure) break;
  }
  return { failed, published };
}

/**
 * Find a working npm. The usual failure here is a version manager whose `npm`
 * shim resolves to nothing because no global runtime is pinned, so fall back to
 * running npm through mise before giving up.
 */
function resolveRuntime(): { npm: string[]; node: string[] } {
  if (capture("npm", ["--version"]).code === 0)
    return { npm: ["npm"], node: ["node"] };
  const versions = capture("mise", ["ls", "--installed", "node"]).out;
  const version = versions.split("\n").at(-1)?.trim().split(/\s+/)[1];
  if (
    version &&
    capture("mise", ["exec", `node@${version}`, "--", "npm", "--version"])
      .code === 0
  ) {
    warn(`No global node on PATH. Using mise exec node@${version}.`);
    const prefix = ["mise", "exec", `node@${version}`, "--"];
    return { npm: [...prefix, "npm"], node: [...prefix, "node"] };
  }
  return fail(
    "npm not found. Pin a global Node (for example: mise use -g node@22) and retry.",
  );
}

function workspacePackages(): Pkg[] {
  return (
    readdirSync(packagesDir)
      .map((entry) => join(packagesDir, entry))
      .filter((dir) => existsSync(join(dir, "package.json")))
      .map((dir) => ({
        dir,
        pkg: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")),
      }))
      // A private package is never published, so it is not compared or built.
      .filter(({ pkg }) => pkg.private !== true)
      .map(({ dir, pkg }) => ({
        dir,
        name: pkg.name as string,
        version: pkg.version as string,
        cli: pkg.bin !== undefined,
      }))
  );
}

/** Print the CI results, add them to the job summary, and set the exit code. */
function finishCi(results: Result[]): void {
  const table = summaryMarkdown(results);
  console.log(`\n${table}`);
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) appendFileSync(summaryFile, table);
  if (results.some((r) => r.outcome === "failed")) process.exit(1);
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const { npm, node } = resolveRuntime();
  const npmRun = (args: string[], cwd?: string) =>
    capture(npm[0]!, [...npm.slice(1), ...args], cwd);
  const npmStream = (args: string[], cwd?: string) =>
    stream(npm[0]!, [...npm.slice(1), ...args], cwd);
  const nodeRun = (args: string[], cwd?: string) =>
    capture(node[0]!, [...node.slice(1), ...args], cwd);

  if (opts.ci) {
    step("Checking the runtime for npm trusted publishing");
    const versions = {
      node: nodeRun(["--version"]).out,
      npm: npmRun(["--version"]).out,
    };
    console.log(`  node ${versions.node}, npm ${versions.npm}`);
    const problems = ciPreflight(versions, process.env, opts.dryRun);
    if (problems.length > 0) fail(problems.join("\n"));
  }

  // --- 1. Decide what needs releasing ---------------------------------------

  const { selected, unmatched } = selectByPaths(
    workspacePackages(),
    opts.paths,
  );
  for (const path of unmatched) {
    const msg = `${path} was released, but this script does not publish it.`;
    if (opts.ci) console.log(`::warning title=Not published::${msg}`);
    else warn(msg);
  }

  step("Comparing workspace versions with the registry");
  const toRelease: Pkg[] = [];
  for (const pkg of selected) {
    const published = npmRun(["view", pkg.name, "versions", "--json"]);
    if (published.code !== 0) {
      console.log(
        `  ${pkg.name}@${pkg.version} — not on the registry yet, first publish`,
      );
      toRelease.push(pkg);
      continue;
    }
    const parsed = JSON.parse(published.out) as string[] | string;
    const versions = Array.isArray(parsed) ? parsed : [parsed];
    const latest = versions.reduce((a, b) => (semverGt(b, a) ? b : a));
    if (versions.includes(pkg.version)) {
      console.log(`  ${pkg.name}@${pkg.version} — already published, skipping`);
    } else if (semverGt(pkg.version, latest)) {
      console.log(
        `  ${pkg.name}@${pkg.version} — ahead of ${latest}, will publish`,
      );
      toRelease.push(pkg);
    } else {
      warn(
        `${pkg.name}@${pkg.version} is behind the registry (${latest}). Skipping.`,
      );
    }
  }

  if (toRelease.length === 0) {
    console.log("\nNothing to release. Every package matches the registry.");
    if (opts.ci) finishCi([]);
    return;
  }

  // --- 2. Preflight ---------------------------------------------------------

  step("Checking the working tree");
  for (const pkg of toRelease) {
    const dirty = capture("git", ["status", "--porcelain", "--", pkg.dir]).out;
    if (dirty && opts.dryRun) {
      warn(
        `Uncommitted changes under ${pkg.name}. A real release would stop here.`,
      );
    } else if (dirty) {
      fail(
        `Uncommitted changes under ${pkg.name}. Publish only what is committed:\n${dirty}`,
      );
    }
  }

  const branch = capture("git", ["rev-parse", "--abbrev-ref", "HEAD"]).out;
  if (branch !== "main") {
    warn(`On branch "${branch}", not main.`);
    // A dry run and a CI run stay non-interactive; a laptop release asks.
    if (
      !opts.dryRun &&
      !opts.ci &&
      (await ask("Continue anyway? [y/N] ")) !== "y"
    )
      fail("Stopped.");
  }

  // --- 3. Build and verify each package -------------------------------------

  const releaseConfig = JSON.parse(
    readFileSync(join(repoRoot, ".github/release-config.json"), "utf8"),
  ) as ReleaseConfig;

  const verify = async (pkg: Pkg): Promise<void> => {
    const id = `${pkg.name}@${pkg.version}`;

    // CI builds the pushed commit, which can be later than the commit Release
    // Please tagged. Publish only when the package's files are the same in
    // both, so a version never ships sources it was not released with.
    if (opts.ci) {
      const dir = relative(repoRoot, pkg.dir);
      const tag = releaseTag(dir, pkg.version, releaseConfig);
      step(`[${pkg.name}] Comparing ${dir} with the release tag ${tag}`);
      const fetched = capture("git", [
        "fetch",
        "--no-tags",
        "--depth=1",
        "origin",
        `+refs/tags/${tag}:refs/tags/${tag}`,
      ]);
      if (fetched.code !== 0) {
        const msg = `Release tag ${tag} not found. CI publishes only what Release Please tagged.`;
        if (!opts.dryRun) throw new Error(msg);
        warn(`${msg} A real CI run would stop here.`);
      } else if (
        capture("git", ["diff", "--quiet", tag, "HEAD", "--", dir]).code !== 0
      ) {
        throw new Error(
          `${dir} differs between ${tag} and the commit this run built. Publish ${id} from the tag on a laptop instead.`,
        );
      }
    }

    step(`[${pkg.name}] Typecheck and build`);
    if ((await stream("bun", ["run", "check"], pkg.dir)) !== 0)
      throw new Error(`Build failed for ${id}.`);

    step(`[${pkg.name}] Assembling package files`);
    // npm includes a LICENSE next to package.json automatically. The repo keeps
    // one canonical copy at the root, so mirror it in rather than duplicating
    // it in version control.
    copyFileSync(join(repoRoot, "LICENSE"), join(pkg.dir, "LICENSE"));

    // A package with no `bin`, such as a lint config, ships files and no CLI.
    if (pkg.cli) {
      const bin = join(pkg.dir, "dist/cli.js");
      if (!existsSync(bin)) throw new Error(`Missing build output: ${bin}`);
      if (!readFileSync(bin, "utf8").startsWith("#!/usr/bin/env node")) {
        throw new Error(
          `${id}: dist/cli.js lost its shebang — it would not run as a CLI.`,
        );
      }
      if (!(statSync(bin).mode & 0o111))
        throw new Error(`${id}: dist/cli.js is not executable.`);

      // The artifact must run under plain Node, not just under Bun. This is the
      // only check that would catch a Bun-only API sneaking into the bundle.
      step(`[${pkg.name}] Smoke-testing the built CLI under Node`);
      const smoke = nodeRun([bin, "--help"], pkg.dir);
      if (smoke.code !== 0)
        throw new Error(
          `${id}: dist/cli.js failed to run under Node:\n${smoke.err}`,
        );
    }

    step(`[${pkg.name}] Contents of the tarball`);
    if ((await npmStream(["pack", "--dry-run"], pkg.dir)) !== 0)
      throw new Error(`npm pack failed for ${id}.`);
  };

  const results: Result[] = [];
  const verified: Pkg[] = [];
  for (const pkg of toRelease) {
    try {
      await verify(pkg);
      verified.push(pkg);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      // On a laptop a failed check stops the release before anything is
      // published. In CI the other packages still go out.
      if (!opts.ci) fail(msg);
      annotate(`Not published: ${pkg.name}`, msg);
      results.push({ ...pkg, outcome: "failed", detail: msg });
    }
  }

  // --- 4. Authenticate ------------------------------------------------------

  if (opts.ci) {
    step("Authenticating with npm trusted publishing (OIDC)");
  } else {
    const whoami = npmRun(["whoami"]);
    if (whoami.code === 0) {
      step(`Authenticated as ${whoami.out}`);
    } else if (opts.dryRun) {
      // A dry run must not open a browser. Report the gap and carry on.
      warn(
        "Not logged in. A real release would open a browser to authenticate.",
      );
    } else {
      step("Not logged in. Opening a browser to authenticate.");
      // Browser-based auth is npm's default and goes through your identity
      // provider and 2FA. Nothing is stored in the repo.
      if ((await npmStream(["login"])) !== 0) fail("npm login failed.");
    }
  }

  // --- 5. Publish -----------------------------------------------------------

  const ids = verified.map((p) => `${p.name}@${p.version}`);
  if (opts.dryRun) {
    console.log(
      `\nDry run. Would publish to the "${opts.distTag}" tag:\n  ${ids.join("\n  ")}`,
    );
    if (opts.ci) {
      for (const pkg of verified)
        results.push({ ...pkg, outcome: "would publish" });
      finishCi(results);
    }
    return;
  }

  if (!opts.ci) {
    console.log(
      `\nAbout to publish to the "${opts.distTag}" tag, publicly:\n  ${ids.join("\n  ")}`,
    );
    if ((await ask("Publish? [y/N] ")) !== "y")
      fail("Stopped. Nothing was published.");
  }

  const tags: string[] = [];
  const { failed, published } = await publishEach(
    verified,
    async (pkg) => {
      const id = `${pkg.name}@${pkg.version}`;
      // Under trusted publishing npm attaches provenance by itself.
      const args = ["publish", "--access", "public", "--tag", opts.distTag];
      if (opts.otp) args.push("--otp", opts.otp);
      step(`[${pkg.name}] Publishing ${id}`);
      const code = await npmStream(args, pkg.dir);
      if (code !== 0 || opts.ci) return code;

      // --- 6. Tag -----------------------------------------------------------
      // On a laptop only. In CI, release-please has already tagged the release.
      const tag = `${pkg.name.split("/").pop()}-v${pkg.version}`;
      step(`Published ${id}. Tagging ${tag}`);
      if (capture("git", ["tag", "-a", tag, "-m", id]).code !== 0) {
        warn(`Could not create tag ${tag}. Create it by hand if you want one.`);
      } else {
        tags.push(tag);
      }
      return 0;
    },
    !opts.ci,
  );

  if (opts.ci) {
    for (const pkg of published) results.push({ ...pkg, outcome: "published" });
    for (const pkg of failed) {
      const hint = trustedPublisherHint(pkg.name, process.env);
      annotate(`npm publish failed: ${pkg.name}`, hint);
      results.push({ ...pkg, outcome: "failed", detail: hint });
    }
    finishCi(results);
    return;
  }

  if (failed.length > 0) {
    fail(
      `Publish failed for ${failed[0]!.name}@${failed[0]!.version}. If it asked for a one-time password, retry with --otp <code>.`,
    );
  }

  if (tags.length > 0) {
    console.log(
      `\nTags created locally. Push them with:\n  git push origin ${tags.join(" ")}`,
    );
  }
  console.log(`\nLive:\n${published.map((p) => `  npx ${p.name}`).join("\n")}`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    fail(error instanceof Error ? error.message : String(error));
  });
}
