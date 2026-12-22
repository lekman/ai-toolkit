import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { hooksProblem, parse, reasonIn, refusal } from "./hook-skip-guard.ts";
import { installIn, worktreesAdded } from "./worktree-hooks.ts";

const flag = "--no-" + "verify";

describe("commands that skip or turn off the hooks", () => {
  it.each([
    `git push ${flag}`,
    `git push -q ${flag} -u origin x`,
    `git push origin x ${flag}`,
    `git -C ../wt push ${flag}`,
    `git commit ${flag} -m x`,
    `git commit -m x ${flag}`,
    "git commit -n -m x",
    "git commit -nm x",
    "git commit -anm x",
    `git merge ${flag} feature`,
    `git rebase ${flag} main`,
    `git am ${flag} fix.patch`,
    "git am -n fix.patch",
    `git cherry-pick ${flag} abc123`,
    "git push --no-verif",
    "HUSKY=0 git push origin x",
    "HUSKY=0 git commit -m x",
    "export HUSKY=0; git push",
    "HUSKY_SKIP_HOOKS=1 git commit -m x",
    "SKIP=eslint,prettier git commit -m x",
    "LEFTHOOK=0 git push",
    "env HUSKY=0 git push",
    "git -c core.hooksPath=/dev/null push",
    "git -ccore.hooksPath= commit -m x",
    "git config core.hooksPath /tmp/none",
    "git config --local core.hooksPath ''",
    "git config --unset core.hooksPath",
    "GIT_CONFIG_PARAMETERS=\"'core.hooksPath'='/dev/null'\" git push",
    `cd ../wt && git push ${flag}`,
    `git add . && git commit ${flag} -m "x"`,
    `bash -c "git push ${flag}"`,
    `sh -c 'git commit -n -m x'`,
    `echo $(git push ${flag})`,
    `eval "git push ${flag}"`,
    `sudo -u build git push ${flag}`,
    `true\ngit push ${flag}`,
    `git commit -S ${flag} -m x`,
    "git commit -u -n -m x",
    "git -c core.hooksPath push origin x",
    `git commit -m "$(cat <<'EOF'\ndon't\nEOF\n)" && git push ${flag}`,
    `bash <<EOF\ngit push ${flag}\nEOF`,
    `echo 'git push ${flag}' | sh`,
    `bash <<< "git push ${flag}"`,
    `F=${flag}; git push $F`,
    `cat <<EOF\n$(git push ${flag})\nEOF`,
    "git config core.hooksPath list",
    "git config core.hooksPath get",
    "git config set core.hooksPath /tmp/none",
    `timeout 30 git push ${flag}`,
    `timeout -s KILL 30 git push ${flag}`,
    `printf '%s %s %s\\n' git push ${flag} | sh`,
  ])("refuses %p", (command) => {
    expect(reasonIn(command)).toBeTruthy();
  });
});

describe("commands that only name the words", () => {
  it.each([
    "git push -u origin x",
    "git push -n origin x",
    "git merge -n feature",
    "git rebase -n main",
    'git commit -m "skip --no-verify next time"',
    `git commit -m "${flag} is refused now"`,
    `git commit -m ${flag}`,
    `git commit -F - <<'EOF'\nRefuse git push ${flag} and HUSKY=0\nEOF`,
    `gh pr create --draft --body "pushed with ${flag}"`,
    `grep -rn -- "${flag}" docs`,
    `rg "HUSKY=0|SKIP=" .`,
    `git log --grep="${flag}"`,
    `echo "git push ${flag}"`,
    `printf '%s\\n' 'HUSKY=0 git push'`,
    "git config --get core.hooksPath",
    "git config core.hooksPath",
    "git config --list --show-origin",
    `cat <<EOF > note.md\ngit commit -n\nEOF`,
    `hc send t1 "H-1 DONE: ${flag} is refused"`,
    "# git push --no-verify\ngit status",
    "SKIP= git commit -m x",
    "HUSKY=1 git commit -m x",
    `git commit -m "$(cat <<'EOF'\nIt doesn't skip ${flag}\nEOF\n)" && git push`,
    `cat <<EOF | grep x\ngit push ${flag}\nEOF`,
    "git commit -S -m x",
    `cat <<'EOF'\n$(git push ${flag})\nEOF`,
    "timeout 30 git status",
    "git config get core.hooksPath",
    "git config --get core.hooksPath list",
  ])("allows %p", (command) => {
    expect(reasonIn(command)).toBeNull();
  });
});

describe("reading a command line", () => {
  it("leaves out quotes, a here-document's body and redirection targets", () => {
    expect(
      parse(`git commit -F - <<'EOF' 2>&1 >/dev/null\nbody\nEOF\ngit push`)
        .commands,
    ).toEqual([
      ["git", "commit", "-F", "-"],
      ["git", "push"],
    ]);
    expect(parse(`a "b c" 'd e' f\\ g`).commands).toEqual([
      ["a", "b c", "d e", "f g"],
    ]);
  });

  it("finds command substitutions, also inside double quotes", () => {
    expect(parse('echo "$(git push)" `git status`').nested).toEqual([
      "git push",
      "git status",
    ]);
  });

  it("says what to do instead", () => {
    const text = refusal("x");
    expect(text).toContain("find why it fails and fix that");
    expect(text).toContain("stop and tell the operator");
  });
});

/** A repository whose hooks live in an ignored folder, as Husky keeps them, with one linked worktree. */
function repository() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hook-skip-")));
  const main = join(root, "main");
  const run = (cwd: string, ...args: string[]) => {
    const out = Bun.spawnSync(["git", ...args], { cwd, stderr: "pipe" });
    if (out.exitCode !== 0) throw new Error(out.stderr.toString());
  };
  mkdirSync(join(main, ".husky", "_"), { recursive: true });
  writeFileSync(join(main, ".husky", "pre-commit"), "exit 0\n");
  writeFileSync(join(main, ".husky", "_", "pre-commit"), "exit 0\n", {
    mode: 0o755,
  });
  writeFileSync(join(main, ".gitignore"), ".husky/_\n");
  run(main, "init", "-q", "-b", "main");
  run(main, "config", "user.email", "test@example.com");
  run(main, "config", "user.name", "Test");
  run(main, "config", "core.hooksPath", ".husky/_");
  run(main, "add", ".");
  run(main, "commit", "-qm", "init");
  const tree = join(root, "tree");
  run(main, "worktree", "add", "-q", "-b", "topic", tree);
  return { main, tree, root };
}

describe("a worktree with no hooks installed", () => {
  it("refuses a commit or push there and gives the install command", () => {
    const { main, tree } = repository();
    expect(hooksProblem(main)).toBeNull();
    const problem = hooksProblem(tree);
    expect(problem).toContain("no hooks");
    expect(problem).toContain("husky");
    expect(reasonIn("git commit -m x", { dir: tree })).toBe(problem);
    expect(reasonIn(`cd ${tree} && git push`, { dir: main })).toBe(problem);
    expect(reasonIn(`git -C ${tree} push`, { dir: main })).toBe(problem);
    // Reading and other subcommands are not refused.
    expect(reasonIn("git status", { dir: tree })).toBeNull();
    expect(reasonIn("git push", { dir: main })).toBeNull();
  });

  it("reads a group's cd and a substitution where they run", () => {
    const hooks = (dir: string) => (dir === "/bare" ? "no hooks" : null);
    // A cd inside ( … ) ends with the group, so the push runs in /bare.
    expect(reasonIn("(cd /ok); git push", { dir: "/bare", hooks })).toBe(
      "no hooks",
    );
    expect(reasonIn("(cd /bare); git push", { dir: "/ok", hooks })).toBeNull();
    expect(reasonIn("cd /bare; git push", { dir: "/ok", hooks })).toBe(
      "no hooks",
    );
    // A substitution runs after the cd before its command.
    expect(
      reasonIn('cd /bare && echo "$(git commit -m x)"', { dir: "/ok", hooks }),
    ).toBe("no hooks");
    expect(reasonIn("cd -- /bare && git push", { dir: "/ok", hooks })).toBe(
      "no hooks",
    );
  });

  it("counts only executable hooks in the hooks folder", () => {
    const { main } = repository();
    const only = join(main, "only-notes");
    mkdirSync(only);
    writeFileSync(join(only, "README.md"), "notes\n");
    Bun.spawnSync(["git", "config", "core.hooksPath", "only-notes"], {
      cwd: main,
    });
    expect(hooksProblem(main)).toContain("no hooks");
  });

  it("finds a Lefthook or pre-commit setup whose hooks are not installed", () => {
    const { main, root } = repository();
    // The machine's own global git config may set a hooks folder; read none.
    const global = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = join(root, "no-global-config");
    writeFileSync(process.env.GIT_CONFIG_GLOBAL, "");
    Bun.spawnSync(["git", "config", "--unset", "core.hooksPath"], {
      cwd: main,
      env: process.env,
    });
    Bun.spawnSync(["rm", "-rf", join(main, ".husky")]);
    expect(hooksProblem(main)).toBeNull();
    writeFileSync(join(main, "lefthook.yml"), "pre-commit: {}\n");
    expect(hooksProblem(main)).toContain("Lefthook");
    const hooks = join(main, ".git", "hooks");
    mkdirSync(hooks, { recursive: true });
    writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nlefthook run\n", {
      mode: 0o755,
    });
    expect(hooksProblem(main)).toBeNull();
    if (global === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = global;
  });

  it("finds the folder that git worktree add makes", () => {
    expect(
      worktreesAdded(
        "git worktree add -b topic ../tree origin/main",
        "/r/main",
      ),
    ).toEqual(["/r/tree"]);
    expect(
      worktreesAdded("cd /r && git -C main worktree add tree", "/x"),
    ).toEqual(["/r/main/tree"]);
    expect(worktreesAdded('echo "git worktree add x"', "/r")).toEqual([]);
    expect(
      worktreesAdded("bash -c 'git worktree add ../new'", "/r/main"),
    ).toEqual(["/r/new"]);
    expect(
      worktreesAdded("echo $(git worktree add ../new)", "/r/main"),
    ).toEqual(["/r/new"]);
    expect(
      worktreesAdded("cd -- /r/main && git worktree add ../new", "/x"),
    ).toEqual(["/r/new"]);
    expect(
      worktreesAdded("(cd /r/other); git worktree add child", "/r/main"),
    ).toEqual(["/r/main/child"]);
    expect(worktreesAdded("git -C worktree worktree add ../new", "/r")).toEqual(
      ["/r/new"],
    );
  });

  it("says so after git worktree add when it cannot install them, and fetches nothing", () => {
    const { tree } = repository();
    const notes = installIn([tree]);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain(tree);
    expect(notes[0]).toContain("npm install");
  });

  it("installs from the worktree's top when the session starts in a subfolder", () => {
    const { tree } = repository();
    const sub = join(tree, "packages", "x");
    mkdirSync(sub, { recursive: true });
    const bin = join(tree, "node_modules", ".bin");
    mkdirSync(bin, { recursive: true });
    // A stand-in for Husky: it writes the hooks folder, as `husky` does.
    writeFileSync(
      join(bin, "husky"),
      '#!/bin/sh\nmkdir -p .husky/_ && echo "exit 0" > .husky/_/pre-commit && chmod +x .husky/_/pre-commit\n',
      { mode: 0o755 },
    );
    expect(installIn([sub])).toEqual([
      `Installed the git hooks in the new worktree ${tree} with \`${join(bin, "husky")}\`.`,
    ]);
    expect(hooksProblem(tree)).toBeNull();
  });
});
