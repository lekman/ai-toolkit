import { expect, test } from "bun:test";

import {
  ciPreflight,
  parseArgs,
  parseManifest,
  type Pkg,
  publishEach,
  registryState,
  releaseTag,
  selectByPaths,
  semverGt,
  summaryMarkdown,
  tarballMismatch,
  tarballName,
  trustedPublisherHint,
} from "./release";

const pkg = (name: string): Pkg => ({
  cli: true,
  dir: `/repo/packages/${name}`,
  name: `@lekman/${name}`,
  version: "1.0.0",
});
const OIDC = { ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.example" };
const MINIMUM = { node: "v22.14.0", npm: "11.5.1" };

test("the laptop flow keeps its defaults", () => {
  expect(parseArgs([])).toEqual({
    ci: false,
    distTag: "latest",
    dryRun: false,
  });
  expect(parseArgs(["--tag", "next", "--otp", "123456"])).toEqual({
    ci: false,
    distTag: "next",
    dryRun: false,
    otp: "123456",
  });
});

test("--ci reads release-please's paths_released", () => {
  const opts = parseArgs([
    "--ci",
    "--pack",
    "out",
    "--paths",
    '["packages/biome-config","packages/claude-local/"]',
  ]);
  expect(opts.ci).toBe(true);
  expect(opts.pack).toBe("out");
  expect(opts.paths).toEqual([
    "packages/biome-config",
    "packages/claude-local",
  ]);
});

test("--ci needs exactly one of --pack and --publish", () => {
  expect(() => parseArgs(["--ci"])).toThrow(/--pack <dir>/);
  expect(() => parseArgs(["--ci", "--pack", "a", "--publish", "a"])).toThrow(
    /one of/,
  );
  expect(parseArgs(["--ci", "--publish", "a"]).publish).toBe("a");
});

test("--pack and --publish need a folder", () => {
  expect(() => parseArgs(["--ci", "--pack"])).toThrow(/needs a folder/);
  expect(() => parseArgs(["--ci", "--publish", "--dry-run"])).toThrow(
    /needs a folder/,
  );
});

test("--pack and --publish are refused outside CI", () => {
  expect(() => parseArgs(["--pack", "a"])).toThrow(/only with --ci/);
  expect(() => parseArgs(["--publish", "a"])).toThrow(/only with --ci/);
});

test("--publish reads the manifest, not --paths", () => {
  expect(() => parseArgs(["--ci", "--publish", "a", "--paths", "[]"])).toThrow(
    /only with --pack/,
  );
});

test("--ci refuses a one-time password", () => {
  expect(() => parseArgs(["--ci", "--otp", "123456"])).toThrow(/--otp/);
});

test("--paths is refused outside CI, so the laptop flow is unchanged", () => {
  expect(() => parseArgs(["--paths", "[]"])).toThrow(/only with --ci/);
});

test("--paths must be a JSON array of strings", () => {
  expect(() => parseArgs(["--ci", "--paths", "packages/x"])).toThrow(/JSON/);
  expect(() => parseArgs(["--ci", "--paths", '{"a":1}'])).toThrow(/array/);
  expect(() => parseArgs(["--ci", "--paths"])).toThrow(/JSON array/);
});

test("an unknown argument is an error", () => {
  expect(() => parseArgs(["--force"])).toThrow(/Unknown argument/);
});

test("only the released packages are selected", () => {
  const pkgs = [pkg("biome-config"), pkg("claude-local"), pkg("claude-docker")];
  const { selected, unmatched } = selectByPaths(
    pkgs,
    ["packages/biome-config", "packages/rag/core"],
    "/repo",
  );
  expect(selected.map((p) => p.name)).toEqual(["@lekman/biome-config"]);
  expect(unmatched).toEqual(["packages/rag/core"]);
});

test("with no paths every package is a candidate", () => {
  const pkgs = [pkg("biome-config"), pkg("claude-local")];
  expect(selectByPaths(pkgs, undefined, "/repo").selected).toEqual(pkgs);
});

test("an empty release selects nothing", () => {
  expect(selectByPaths([pkg("biome-config")], [], "/repo").selected).toEqual(
    [],
  );
});

test("semverGt reads node's leading v", () => {
  expect(semverGt("v24.1.0", "22.14.0")).toBe(true);
  expect(semverGt("22.14.0", "v22.14.0")).toBe(false);
  expect(semverGt("11.5.1", "11.5.0")).toBe(true);
});

test("the preflight passes at the documented minimums with an OIDC token", () => {
  expect(ciPreflight(MINIMUM, OIDC, false)).toEqual([]);
});

test("the preflight names a Node or npm below the minimum", () => {
  const problems = ciPreflight(
    { node: "v20.19.0", npm: "10.9.8" },
    OIDC,
    false,
  );
  expect(problems).toHaveLength(2);
  expect(problems[0]).toContain("22.14.0");
  expect(problems[1]).toContain("11.5.1");
});

test("the preflight needs the OIDC token, except in a dry run", () => {
  expect(ciPreflight(MINIMUM, {}, false)[0]).toContain("id-token: write");
  expect(ciPreflight(MINIMUM, {}, true)).toEqual([]);
});

test("the failure hint names the fix on npmjs.com", () => {
  const hint = trustedPublisherHint("@lekman/claude-docker", {
    GITHUB_REPOSITORY: "lekman/ai-toolkit",
    GITHUB_WORKFLOW_REF:
      "lekman/ai-toolkit/.github/workflows/cd.yml@refs/heads/main",
  });
  expect(hint).toContain("@lekman/claude-docker");
  expect(hint).toContain("Trusted Publisher");
  expect(hint).toContain("repository lekman/ai-toolkit");
  expect(hint).toContain("workflow cd.yml");
  expect(hint).toContain("environment npm");
  expect(hint).toContain(
    "https://www.npmjs.com/package/@lekman/claude-docker, then Settings",
  );
});

test("the failure hint falls back to this repository and cd.yml", () => {
  const hint = trustedPublisherHint("@lekman/biome-config", {});
  expect(hint).toContain("repository lekman/ai-toolkit");
  expect(hint).toContain("workflow cd.yml");
});

test("in CI one failed publish does not skip the others", async () => {
  const pkgs = [pkg("biome-config"), pkg("claude-docker"), pkg("claude-local")];
  const tried: string[] = [];
  const result = await publishEach(
    pkgs,
    async (p) => {
      tried.push(p.name);
      return p.name === "@lekman/biome-config" ? 1 : 0;
    },
    false,
  );
  expect(tried).toHaveLength(3);
  expect(result.failed.map((p) => p.name)).toEqual(["@lekman/biome-config"]);
  expect(result.published.map((p) => p.name)).toEqual([
    "@lekman/claude-docker",
    "@lekman/claude-local",
  ]);
});

test("on a laptop the first failed publish stops the run", async () => {
  const pkgs = [pkg("biome-config"), pkg("claude-docker")];
  const tried: string[] = [];
  const result = await publishEach(
    pkgs,
    async (p) => {
      tried.push(p.name);
      return 1;
    },
    true,
  );
  expect(tried).toEqual(["@lekman/biome-config"]);
  expect(result.failed).toHaveLength(1);
});

test("the job summary lists each package with its result", () => {
  const md = summaryMarkdown([
    { name: "@lekman/biome-config", outcome: "published", version: "0.2.0" },
    {
      detail: "a | b\nc \\",
      name: "@lekman/claude-docker",
      outcome: "failed",
      version: "0.3.3",
    },
  ]);
  expect(md).toContain("| `@lekman/biome-config@0.2.0` | published |  |");
  expect(md).toContain(
    "| `@lekman/claude-docker@0.3.3` | failed | a \\| b c \\\\ |",
  );
});

test("the job summary says so when nothing needed publishing", () => {
  expect(summaryMarkdown([])).toContain("Nothing to publish");
});

test("the build job's summary has its own title", () => {
  expect(summaryMarkdown([], "npm pack")).toStartWith("### npm pack\n");
});

test("the tarball name follows npm pack's naming", () => {
  expect(tarballName("@lekman/biome-config", "0.2.0")).toBe(
    "lekman-biome-config-0.2.0.tgz",
  );
  expect(tarballName("plain", "1.0.0")).toBe("plain-1.0.0.tgz");
});

test("the manifest lists the packed tarballs", () => {
  const packed = [
    {
      name: "@lekman/biome-config",
      tarball: "lekman-biome-config-0.2.0.tgz",
      version: "0.2.0",
    },
  ];
  expect(parseManifest(JSON.stringify(packed))).toEqual(packed);
  expect(parseManifest("[]")).toEqual([]);
});

test("a manifest entry cannot point outside the pack folder", () => {
  const entry = (tarball: string) =>
    JSON.stringify([{ name: "x", tarball, version: "1.0.0" }]);
  expect(() => parseManifest(entry("../x-1.0.0.tgz"))).toThrow(/tarballs/);
  expect(() => parseManifest(entry("x-1.0.0.zip"))).toThrow(/tarballs/);
  expect(() => parseManifest('{"packed":[]}')).toThrow(/tarballs/);
});

const RELEASE_CONFIG = {
  "include-component-in-tag": true,
  "include-v-in-tag": true,
  packages: { "packages/biome-config": { component: "biome-config" } },
  "tag-separator": "@",
};

test("the release tag matches Release Please's naming", () => {
  expect(releaseTag("packages/biome-config", "0.2.0", RELEASE_CONFIG)).toBe(
    "biome-config@v0.2.0",
  );
});

test("the release tag follows the config's defaults when a field is absent", () => {
  expect(
    releaseTag("packages/claude-local", "1.0.0", {
      packages: { "packages/claude-local": {} },
    }),
  ).toBe("claude-local-v1.0.0");
});

test("a path Release Please does not track has no release tag", () => {
  expect(() => releaseTag("packages/other", "1.0.0", RELEASE_CONFIG)).toThrow(
    /not in the Release Please config/,
  );
});

test("a version publishes only when it is new or ahead of the registry", () => {
  expect(registryState("0.2.0", undefined)).toEqual({ state: "first" });
  expect(registryState("0.2.0", ["0.1.0", "0.2.0"])).toEqual({
    state: "published",
  });
  expect(registryState("0.2.0", ["0.1.0"])).toEqual({
    latest: "0.1.0",
    state: "ahead",
  });
});

test("a version a later one has overtaken is behind, so a retry skips it", () => {
  expect(registryState("0.2.0", ["0.1.0", "0.3.0"])).toEqual({
    latest: "0.3.0",
    state: "behind",
  });
});

test("a tarball must hold the package and version the manifest names", () => {
  const want = { name: "@lekman/biome-config", version: "0.2.0" };
  expect(
    tarballMismatch(want, '{"name":"@lekman/biome-config","version":"0.2.0"}'),
  ).toBeUndefined();
  expect(
    tarballMismatch(want, '{"name":"@lekman/biome-config","version":"0.1.0"}'),
  ).toContain("@lekman/biome-config@0.1.0");
  expect(tarballMismatch(want, "")).toContain("no readable");
  expect(tarballMismatch(want, "null")).toContain("no readable");
});
