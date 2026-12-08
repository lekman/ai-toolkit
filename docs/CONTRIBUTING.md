# Contributing

[ai-toolkit](../README.md) / [Docs](README.md)

How to work in this repo. Consumer documentation lives in each folder's
`README.md`; anything that assumes you have the repo checked out belongs here or
in a package's own `CONTRIBUTING.md`.

## Where Things Go

The top level is flat and grouped by how each thing is consumed. [CLAUDE.md](../CLAUDE.md)
is the navigation map; the short version:

| Folder       | For                                                       |
| ------------ | --------------------------------------------------------- |
| `standards/` | Base Claude instruction files, dropped into `~/.claude`.  |
| `security/`  | Security settings by level.                               |
| `privacy/`   | Keeping PII, PHI, and financial data away from the model. |
| `practices/` | Operating models and patterns. Prose, not config.         |
| `docs/`      | Concepts that span more than one practice.                |
| `plugins/`   | Claude Code plugins. Also makes this repo a marketplace.  |
| `packages/`  | Runnable TypeScript: CLIs, MCP servers, base projects.    |

If a change is guidance, it goes in `practices/`. If it is something you install
and run, it goes in `packages/` or `plugins/`. If it explains _why_ across
several of those, it goes in `docs/`.

Every folder carries its own `README.md`. Add one when you add a folder.

## Writing

The repo's own standards apply to its documentation, not only to the
instructions it ships:

- [standards/TONE.md](../standards/TONE.md): plain language, no empty modifiers
  ("comprehensive", "robust", "seamless"), no filler agreement. Assume the reader
  does not have English as a first language.
- [.claude/rules/markdown.md](../.claude/rules/markdown.md): every link points
  at a **file**, never a bare directory. `[security](security/)` breaks silently
  when files move; `[security/README.md](security/README.md)` does not.

Say what something costs, not only what it does. A README that lists benefits and
omits the trade is not finished.

### No client-identifying content — in files or messages

The repo is public. Client names, their repository names, ticket keys, internal
system names and meeting titles never appear in it, in either the files or the
commit messages. Examples use placeholders (Acme, Globex, PROJ-123).

Messages matter as much as files and are worse to get wrong: they travel into
pull request titles, notifications and release notes, and a changelog generator
turns them into a shipped artefact. Describe the shape of the change instead of
the party it came from.

```text
bad   fix(rag): stop indexing Acme Ltd meeting notes
good  fix(rag): stop indexing notes from an excluded folder
```

Enforced in two places, because either alone is skippable:

- **Locally**, `pre-commit` and `commit-msg` hooks from `.githooks/`. Install
  once per clone with `scripts/install-hooks.sh`. Both yield to `--no-verify`.
- **In CI**, on every push and pull request. The term list is gitignored, so
  the workflow reads it from the `CLIENT_TERMS` repository secret; a missing
  secret **fails the job** rather than skipping, since a scan that passes for
  want of anything to match on is the worst possible green.

CI runs with `--quiet`, reporting locations but never the matched text — this
repository is public, so its build logs are too.

Audit what is already committed:

```bash
scripts/check-no-client-content.sh --history    # file content, every blob
scripts/check-no-client-content.sh --messages   # every commit message
```

A working tree going clean does not clean the history behind it: a fix commit
corrects the tip and leaves the earlier blob published.

## Commits

Conventional commits, enforced by commitlint ([config](../commitlint.config.mjs)).

```text
feat(packages): add @lekman/claude-local for running Claude Code locally
docs(practices): add the local-models practice
refactor(claude-local)!: collapse to a single claude-local command
```

Scope is the folder or package the change lives in. Use `!` and a
`BREAKING CHANGE:` footer when a published interface changes.

Group related work into one commit and unrelated work into separate ones: a
commit that touches a package and rewrites an unrelated practice is two commits.

## Branches and Pull Requests

Work on a branch, never on `main`. Open a pull request even when working alone:
the PR body is where the reasoning lives once the diff stops explaining itself.

```bash
git checkout -b feat/short-description
# ...
gh pr create --fill
```

State in the PR what you did **not** test. Unverified work described as done is
worse than work described as unverified.

## Tooling

Development tools are pinned per directory in [mise.toml](../mise.toml):

```bash
mise trust && mise install
```

That gets you Bun and Node for the packages, Trunk for linting, and the AWS and
Azure CLIs the cloud launchers use for their session checks. Everything is a
binary download except `azure-cli`, which mise installs through pipx. That one
compiles a large Python package and takes a few minutes, and it is why `python`
and `uv` are in the tool list too.

None of it is needed to _use_ what this repo publishes. A released CLI bundles
its dependencies and runs under plain Node 20 or later.

## Linting

[Trunk](https://trunk.io) runs markdownlint, prettier, gitleaks, trufflehog, and
a diff check, with commitlint as an action. Configuration is in
[.trunk/trunk.yaml](../.trunk/trunk.yaml).

```bash
trunk check          # lint the diff
trunk fmt            # format
```

If `trunk` is not installed, formatting still matters: prettier's defaults are
what the repo is checked against.

## Packages

Everything under `packages/` is TypeScript, built with [Bun](https://bun.sh), and
published for Node. Dependencies are bundled into the build so a published CLI
has no runtime dependencies and a cold `npx` installs nothing: Bun is a
build-time tool, never a requirement for users.

That has one consequence worth stating plainly, because it compiles cleanly and
fails at the worst moment: **`src/` may use Node APIs only.** A `Bun.*` call
builds fine, ships fine, and then crashes for every user who does not have Bun.

Each package carries its own `CONTRIBUTING.md` with its layout, its release
process, and whatever is specific to it:

- [packages/claude-local/CONTRIBUTING.md](../packages/claude-local/CONTRIBUTING.md):
  the `claude-local` CLI, covering building, adding a model to the catalog, and
  publishing to npm.
- [packages/claude-bedrock/CONTRIBUTING.md](../packages/claude-bedrock/CONTRIBUTING.md):
  the `claude-bedrock` CLI, and why it validates nothing that
  `/setup-bedrock` already does.
- [packages/claude-foundry/CONTRIBUTING.md](../packages/claude-foundry/CONTRIBUTING.md):
  the `claude-foundry` CLI, why it validates more than the Bedrock one, and
  the environment variables it must not claim from other backends.

### Releasing

Packages publish from GitHub Actions with npm
[trusted publishing](https://docs.npmjs.com/trusted-publishers/). No npm token
exists anywhere. The job exchanges a short-lived OIDC token for each publish,
and npm attaches a provenance attestation to every version it publishes this
way.

1. Merge a pull request to `main`. Release Please opens or updates a release
   pull request with the version bumps and changelogs.
2. Merge the release pull request. [cd.yml](../.github/workflows/cd.yml)
   then runs two jobs for the packages that release created.
3. The `build` job runs [scripts/release.ts](../scripts/release.ts) with
   `--ci --pack`. It has read-only access and cannot request an OIDC token.
   It runs the same build and checks as a laptop release for each package
   that is ahead of the registry, and packs it with `npm pack`. It first
   checks that the package's folder is the same in the built commit as at its
   release tag, such as `biome-config@v0.2.0`, so a version never ships files
   it was not released with. It uploads the tarballs as the `npm-tarballs`
   artifact.
4. The `publish` job runs in the GitHub environment `npm`, which only the
   `main` branch can deploy to. It downloads the tarballs and runs the script
   with `--ci --publish`, which runs `npm publish <tarball>` for each one. It
   installs nothing and builds nothing, so only npm runs while the job can
   request an OIDC token.

In both jobs a package that fails is reported by name, with the npmjs.com
setting that fixes it where there is one, and the others go on. Each job's
summary lists every package and its result.

When a publish fails, fix the cause, then open the failed run in the Actions
tab and choose **Re-run failed jobs**. The re-run keeps the released paths, the
commit and the tarballs, and skips any package that is already on npm. A new
push does not retry it, because Release Please reports a release only once.
When the run is too old to re-run, open **Actions**, then **Continuous
Deployment**, choose **Run workflow** on `main`, and tick
**publish_unpublished**. That run builds and publishes every package whose
version is ahead of npm, with the same checks and the same environment. If a
later version of the package is already on npm, the script skips the missing
one, so build it from its tag and run `npm publish --tag previous` by hand. A
dist-tag other than `latest` keeps `latest` on the newer version.

To try the CI mode without publishing, run
`bun run release --ci --pack .tmp/npm-pack --dry-run`, then
`bun run release --ci --publish .tmp/npm-pack --dry-run`. The second needs npm
11.5.1 or later and Node 22.14.0 or later, as trusted publishing does.

#### Setting Up a Package on npmjs.com

Do this once per package, for `@lekman/biome-config`, `@lekman/claude-docker`,
`@lekman/claude-bedrock`, `@lekman/claude-local` and `@lekman/claude-foundry`.

1. On npmjs.com open the package, then **Settings**, and find the **Trusted
   Publisher** section. Choose **GitHub Actions**.
2. Enter organization or user `lekman`, repository `ai-toolkit`, workflow
   filename `cd.yml`, and **Environment name** `npm`. The publish job runs in
   that environment, and npm then accepts no job that runs outside it. The
   values are case-sensitive.
3. Under **Allowed actions**, allow **npm publish**. A trusted publisher created
   after 3 September 2026 allows only `npm stage publish` until you do, and the
   job runs `npm publish`.
4. Set it up shortly before the package's next release. npm expires a trusted
   publisher that has not completed a publish within 2 days of being created.
   An expired one cannot be edited: delete it and add it again.
5. After the first CI publish of the package succeeds, open **Settings**, then
   **Publishing access**, select **Require two-factor authentication and
   disallow tokens**, and save. Trusted publishing keeps working, and no
   token can publish the package any more.

npm does not check these values when you save them. A mistake shows up only as
a failed publish, usually `ENEEDAUTH`. npm's documentation lists the
environment only as optional, and does not say whether a trusted publisher with
no environment accepts a job that runs in one. Change the environment in
cd.yml and on all five packages together. The package's `repository.url` in
`package.json` must match `github.com/lekman/ai-toolkit` exactly, as it does
today.

#### Releasing From a Laptop

`bun run release` still works, as the fallback. It authenticates with
browser-based `npm login`, not a token: npm revoked classic tokens in early
2026 and write-enabled granular tokens now expire in days. It asks before it
publishes and tags each release locally. A laptop publish carries no
provenance. It keeps working after a package disallows tokens, because npm
then asks for a two-factor code at each interactive publish.

## Scope

Anthropic (Claude) only. No other model ecosystems: not as a comparison, not as
a fallback. The one exception is describing something Claude tooling must
interoperate with, such as an OpenAI-shaped local endpoint, where the difference
is the point being made.
