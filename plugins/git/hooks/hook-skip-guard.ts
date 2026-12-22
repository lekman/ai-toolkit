#!/usr/bin/env bun
// PreToolUse(Bash) guard: no command may commit, push, merge or rebase past a
// repository's git hooks, or turn the hooks off. It reads the shell command as
// the shell would run it, so the words in a commit message, a search, a quoted
// string or a here-document are never read as an option. Before a commit,
// push, merge or am it also checks that the worktree has its hooks installed:
// a new worktree whose core.hooksPath points to a folder it lacks runs no
// hooks and says nothing.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

/** Where the plugin documents the rule. A link, because the hook runs in other repositories. */
export const DOCS =
  "https://github.com/lekman/ai-toolkit/blob/main/plugins/git/README.md#the-hook-skip-guard";

/** One shell command line read into simple commands, and the command substitutions inside it. */
export interface Parsed {
  /** Each simple command as its words, quotes removed. */
  commands: string[][];
  /** The text of each `$(...)`, `` `...` `` and `<(...)`, to be read the same way. */
  nested: string[];
  /** What each command reads on stdin from a here-document or a here-string, by its index. */
  inputs: Map<number, string>;
  /** The indexes of the commands that read the output of the command before them through a pipe. */
  piped: Set<number>;
  /** For each entry of `nested`, the index of the command it runs in, so it is read where that command runs. */
  owners: number[];
  /** For each command, how many `( … )` groups hold it. A group's `cd` ends with the group. */
  depths: number[];
}

/** The index after the `"` that closes a double-quoted string, with its text and the substitutions in it. */
function readDouble(
  src: string,
  start: number,
  nested: string[],
): { text: string; end: number } {
  let text = "";
  let i = start;
  while (i < src.length && src[i] !== '"') {
    const c = src[i]!;
    if (c === "\\" && i + 1 < src.length) {
      const next = src[i + 1]!;
      text += '$`"\\\n'.includes(next) ? (next === "\n" ? "" : next) : c + next;
      i += 2;
      continue;
    }
    if (c === "$" && src[i + 1] === "(") {
      const end = scan(src, i + 2, true).end;
      nested.push(src.slice(i + 2, end - 1));
      text += "$()";
      i = end;
      continue;
    }
    if (c === "`") {
      const close = src.indexOf("`", i + 1);
      const end = close < 0 ? src.length : close;
      nested.push(src.slice(i + 1, end));
      i = end + 1;
      continue;
    }
    text += c;
    i++;
  }
  return { text, end: i + 1 };
}

/**
 * Read a command line into simple commands, as a POSIX shell splits it:
 * quotes, escapes, separators, redirections, comments and here-documents.
 * A here-document's body and a redirection's target are not words of the
 * command. The body, and a here-string, are kept as what the command reads.
 */
export function parse(src: string): Parsed {
  const { commands, depths, inputs, nested, owners, piped } = scan(
    src,
    0,
    false,
  );
  return { commands, depths, inputs, nested, owners, piped };
}

/**
 * Read from `start`. With `inner`, the text is the inside of a `$(` or
 * `<(`, and reading stops after the `)` that closes it; `end` is the index
 * after that `)`.
 */
function scan(
  src: string,
  start: number,
  inner: boolean,
): Parsed & { end: number } {
  const commands: string[][] = [];
  const nested: string[] = [];
  const inputs = new Map<number, string>();
  const piped = new Set<number>();
  const owners: number[] = [];
  const depths: number[] = [];
  /** Give each substitution found so far the command being read as its owner. */
  const own = () => {
    while (owners.length < nested.length) owners.push(commands.length);
  };
  let words: string[] = [];
  let word = "";
  let inWord = false;
  let quoted = false;
  let skipTarget = false;
  let hereString = false;
  let pipeNext = false;
  let depth = 0;
  let heredocNext: boolean | null = null;
  const heredocs: {
    delimiter: string;
    tabs: boolean;
    owner: number;
    expands: boolean;
  }[] = [];
  const endWord = () => {
    own();
    if (!inWord) return;
    if (heredocNext !== null) {
      // A quoted delimiter keeps the body literal; an unquoted one runs its substitutions.
      heredocs.push({
        delimiter: word,
        tabs: heredocNext,
        owner: commands.length,
        expands: !quoted,
      });
      heredocNext = null;
    } else if (hereString) {
      inputs.set(commands.length, word);
      hereString = false;
    } else if (skipTarget) skipTarget = false;
    else words.push(word);
    word = "";
    inWord = false;
    quoted = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length) {
      if (pipeNext) piped.add(commands.length);
      commands.push(words);
      depths.push(depth);
    }
    pipeNext = false;
    words = [];
  };
  let i = start;
  while (i < src.length) {
    const c = src[i]!;
    if (c === "\\") {
      if (src[i + 1] !== "\n") {
        word += src[i + 1] ?? "";
        inWord = true;
        quoted = true;
      }
      i += 2;
      continue;
    }
    if (c === "'" || (c === "$" && src[i + 1] === "'")) {
      const open = c === "'" ? i : i + 1;
      const close = src.indexOf("'", open + 1);
      const end = close < 0 ? src.length : close;
      word += src.slice(open + 1, end);
      inWord = true;
      quoted = true;
      i = end + 1;
      continue;
    }
    if (c === '"') {
      const read = readDouble(src, i + 1, nested);
      word += read.text;
      inWord = true;
      quoted = true;
      i = read.end;
      continue;
    }
    if (c === "$" && src[i + 1] === "(") {
      const end = scan(src, i + 2, true).end;
      nested.push(src.slice(i + 2, end - 1));
      word += "$()";
      inWord = true;
      i = end;
      continue;
    }
    if (c === "`") {
      const close = src.indexOf("`", i + 1);
      const end = close < 0 ? src.length : close;
      nested.push(src.slice(i + 1, end));
      word += "``";
      inWord = true;
      i = end + 1;
      continue;
    }
    if (c === "#" && !inWord) {
      const close = src.indexOf("\n", i);
      i = close < 0 ? src.length : close;
      continue;
    }
    if (c === "\n") {
      endCommand();
      i++;
      for (const doc of heredocs.splice(0)) {
        const body: string[] = [];
        while (i < src.length) {
          const close = src.indexOf("\n", i);
          const line = src.slice(i, close < 0 ? src.length : close);
          i = close < 0 ? src.length : close + 1;
          if ((doc.tabs ? line.replace(/^\t+/, "") : line) === doc.delimiter)
            break;
          body.push(line);
        }
        const text = body.join("\n");
        inputs.set(doc.owner, text);
        if (doc.expands)
          for (const inner of substitutions(text)) {
            nested.push(inner);
            owners.push(doc.owner);
          }
      }
      continue;
    }
    if (c === " " || c === "\t") {
      endWord();
      i++;
      continue;
    }
    if ((c === "<" || c === ">") && src[i + 1] === "(") {
      endWord();
      const end = scan(src, i + 2, true).end;
      nested.push(src.slice(i + 2, end - 1));
      i = end;
      continue;
    }
    if (c === "&" && src[i + 1] === ">") {
      endWord();
      i += src[i + 2] === ">" ? 3 : 2;
      skipTarget = true;
      continue;
    }
    if (c === "<" || c === ">") {
      // A file descriptor in front, such as the 2 of 2>&1, is not a word.
      if (inWord && /^\d+$/.test(word)) {
        word = "";
        inWord = false;
      } else endWord();
      if (src.startsWith("<<<", i)) {
        i += 3;
        hereString = true;
      } else if (src.startsWith("<<", i)) {
        i += 2;
        const tabs = src[i] === "-";
        if (tabs) i++;
        heredocNext = tabs;
      } else {
        i++;
        if (src[i] === ">" || src[i] === "|") i++;
        if (src[i] === "&") i++;
        skipTarget = true;
      }
      continue;
    }
    if (c === ")" && inner && depth === 0) {
      endCommand();
      own();
      return {
        commands,
        depths,
        inputs,
        nested,
        owners,
        piped,
        end: i + 1,
      };
    }
    if (c === "|" && src[i + 1] !== "|") {
      endCommand();
      pipeNext = true;
      i++;
      continue;
    }
    if (";&|()".includes(c)) {
      // The command before a parenthesis ends outside the group it opens or closes.
      endCommand();
      if (c === "(") depth++;
      if (c === ")") depth = Math.max(0, depth - 1);
      i += c === "|" || (c === "&" && src[i + 1] === "&") ? 2 : 1;
      continue;
    }
    word += c;
    inWord = true;
    i++;
  }
  endCommand();
  own();
  return {
    commands,
    depths,
    inputs,
    nested,
    owners,
    piped,
    end: src.length,
  };
}

/** The text of each `$(...)` and `` `...` `` in an expanding here-document body. */
function substitutions(body: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < body.length) {
    if (body[i] === "\\") {
      i += 2;
      continue;
    }
    if (body[i] === "$" && body[i + 1] === "(") {
      const end = scan(body, i + 2, true).end;
      out.push(body.slice(i + 2, end - 1));
      i = end;
      continue;
    }
    if (body[i] === "`") {
      const close = body.indexOf("`", i + 1);
      const end = close < 0 ? body.length : close;
      out.push(body.slice(i + 1, end));
      i = end + 1;
      continue;
    }
    i++;
  }
  return out;
}

/**
 * What `printf` writes for a format and its arguments, for the conversions
 * `%s`, `%b`, `%d` and `%%` and the escapes `\n`, `\t` and `\\`. The
 * format is used again while arguments are left, as printf does.
 */
export function printfText(args: readonly string[]): string {
  const [format = "", ...rest] = args;
  const escapes = (text: string) =>
    text.replace(/\\([nt\\])/g, (_, e: string) =>
      e === "n" ? "\n" : e === "t" ? "\t" : "\\",
    );
  let out = "";
  let at = 0;
  do {
    const before = at;
    out += escapes(format).replace(/%([%sbd])/g, (_, conversion: string) =>
      conversion === "%" ? "%" : (rest[at++] ?? ""),
    );
    if (at === before) break;
  } while (at < rest.length);
  return out;
}

/** Words that start a compound command and are not the command itself. */
const KEYWORDS = new Set([
  "!",
  "{",
  "}",
  "do",
  "elif",
  "else",
  "if",
  "then",
  "time",
  "until",
  "while",
]);

/** Commands that run the command after them, with the options each takes a value for. */
const WRAPPERS: Record<string, readonly string[]> = {
  command: [],
  env: ["-u", "--unset", "-C", "--chdir", "-S", "--split-string"],
  exec: ["-a"],
  nice: ["-n", "--adjustment"],
  nohup: [],
  sudo: ["-u", "-g", "-h", "-p", "-C", "-D", "-r", "-t", "-U"],
  timeout: ["-k", "--kill-after", "-s", "--signal"],
  xargs: ["-I", "-L", "-n", "-P", "-s", "-d", "-E", "-a"],
};

/** Commands that declare variables, as `export HUSKY=0` does. */
const DECLARE = new Set(["declare", "export", "local", "readonly", "typeset"]);

/** Shells that run their `-c` text. */
const SHELLS = new Set(["bash", "dash", "ksh", "sh", "zsh"]);

/** A variable that turns a hook manager's hooks off, or holds the flag that skips them, with why. */
function envReason(name: string, value: string): null | string {
  const upper = name.toUpperCase();
  if (value.split(/\s+/).some(isNoVerify))
    return `\`${name}\` holds --no-verify, to pass it to git`;
  if (upper === "HUSKY" && value !== "1" && value !== "")
    return `\`${name}=${value}\` turns Husky's hooks off`;
  if (upper === "HUSKY_SKIP_HOOKS" && value)
    return `\`${name}\` turns Husky's hooks off`;
  if (upper === "SKIP" && value)
    return `\`SKIP=${value}\` skips pre-commit hooks`;
  if (upper === "PRE_COMMIT_ALLOW_NO_CONFIG" && value)
    return `\`${name}\` lets pre-commit run without its config`;
  if (
    (upper === "LEFTHOOK" && /^(0|false)$/i.test(value)) ||
    (upper.startsWith("LEFTHOOK_EXCLUDE") && value) ||
    (upper === "LEFTHOOK_SKIP" && value)
  )
    return `\`${name}=${value}\` turns Lefthook's hooks off`;
  if (
    /^GIT_CONFIG_(PARAMETERS|VALUE_\d+|KEY_\d+)$/.test(upper) &&
    /core\.hookspath/i.test(value)
  )
    return "setting `core.hooksPath` through the environment moves the hooks away";
  return null;
}

/** Whether an option is `--no-verify`, or an abbreviation git accepts for it. */
const isNoVerify = (option: string) =>
  option.length >= "--no-ve".length && "--no-verify".startsWith(option);

/** Long options of commit and am whose value can come as the next word. */
const VALUE_OPTIONS = new Set([
  "--author",
  "--cleanup",
  "--date",
  "--file",
  "--fixup",
  "--message",
  "--push-option",
  "--strategy",
  "--strategy-option",
  "--exec",
  "--reedit-message",
  "--reuse-message",
  "--squash",
  "--template",
  "--trailer",
]);

/** The short options of each subcommand that hold a value, and whether -n skips hooks there. */
const SHORT: Record<string, { values: string; n: boolean }> = {
  // -C, -p and -S of am, and -u and -S of commit, take a value only when it is attached.
  am: { values: "", n: true },
  "cherry-pick": { values: "mX", n: false },
  commit: { values: "mFCct", n: true },
  merge: { values: "mFsX", n: false },
  push: { values: "o", n: false },
  rebase: { values: "sXx", n: false },
  revert: { values: "mX", n: false },
};

/** The options a git subcommand was given, without the values some of them take. */
function flagsOf(sub: string, options: readonly string[]): string[] {
  const values = SHORT[sub]?.values ?? "";
  const out: string[] = [];
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    if (VALUE_OPTIONS.has(option)) {
      out.push(option);
      i++;
      continue;
    }
    if (!option.startsWith("-")) continue;
    out.push(option);
    if (option.startsWith("--")) continue;
    for (let at = 1; at < option.length; at++)
      if (values.includes(option[at]!)) {
        // The value is the rest of this word, or the next word.
        if (at === option.length - 1) i++;
        break;
      }
  }
  return out;
}

/** Whether `git <sub> <options>` passes -n, the short form of --no-verify, in a group of short options. */
function shortNoVerify(sub: string, options: readonly string[]): boolean {
  const spec = SHORT[sub];
  if (!spec?.n) return false;
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    if (VALUE_OPTIONS.has(option)) {
      i++;
      continue;
    }
    if (!/^-[A-Za-z]/.test(option)) continue;
    for (let at = 1; at < option.length; at++) {
      const flag = option[at]!;
      if (flag === "n") return true;
      if (spec.values.includes(flag)) {
        // The value is the rest of this word, or the next word.
        if (at === option.length - 1) i++;
        break;
      }
    }
  }
  return false;
}

/** Options of git config that read, unset, or take the next word as their value. */
const CONFIG_READS = new Set([
  "--get",
  "--get-all",
  "--get-regexp",
  "--get-urlmatch",
  "--list",
  "-l",
]);
const CONFIG_UNSETS = new Set(["--unset", "--unset-all"]);
const CONFIG_VALUED = new Set([
  "--blob",
  "--default",
  "--file",
  "-f",
  "--type",
  "--comment",
  "--value",
]);
const CONFIG_SUBCOMMANDS = new Set(["get", "list", "set", "unset"]);

/**
 * Why `git config <args>` changes core.hooksPath, or null when it only reads
 * it. The operation is read from where git reads it: an option such as
 * `--get`, or the first word in the newer form `git config get <key>`. In
 * the older form `git config <key> <value>`, a word after the key is the
 * value, even when it reads "get" or "list".
 */
function configReason(args: readonly string[]): null | string {
  const words: string[] = [];
  let reads = false;
  let unsets = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (CONFIG_READS.has(arg)) reads = true;
    else if (CONFIG_UNSETS.has(arg)) unsets = true;
    else if (CONFIG_VALUED.has(arg)) i++;
    else if (!arg.startsWith("-")) words.push(arg);
  }
  const operation = CONFIG_SUBCOMMANDS.has(words[0] ?? "")
    ? words.shift()!
    : "";
  const key = words.findIndex((w) => /^core\.hookspath$/i.test(w));
  if (key < 0) return null;
  const changes =
    unsets ||
    operation === "unset" ||
    operation === "set" ||
    (!operation && !reads && words.length > key + 1);
  return changes ? "changing `core.hooksPath` moves the hooks away" : null;
}

/** What a git command line asks for: its subcommand, the folders of -C, and why it skips hooks. */
export interface GitCall {
  sub: string;
  /** Where the subcommand is in the words given, or -1. */
  at: number;
  /** The folders of each -C, in order. */
  dirs: string[];
  reason: null | string;
}

/** Why a git command skips or turns off hooks, or null. */
export function gitReason(args: readonly string[]): null | string {
  return gitCall(args).reason;
}

/** Read a git command's global options and subcommand. */
export function gitCall(args: readonly string[]): GitCall {
  const dirs: string[] = [];
  let i = 0;
  const call = (sub: string, reason: null | string): GitCall => ({
    sub,
    at: sub ? i : -1,
    dirs,
    reason,
  });
  while (i < args.length && args[i]!.startsWith("-")) {
    const option = args[i]!;
    const value =
      option === "-c" || option === "--config-env"
        ? (args[++i] ?? "")
        : option.startsWith("-c")
          ? option.slice(2)
          : option.startsWith("--config-env=")
            ? option.slice("--config-env=".length)
            : null;
    // git reads `-c name` with no value as `name=true`.
    if (value !== null && /^core\.hookspath(\s*=|$)/i.test(value))
      return call("", "`-c core.hooksPath=...` moves the hooks away");
    if (option === "-C") dirs.push(args[i + 1] ?? "");
    if (["-C", "--git-dir", "--work-tree", "--namespace"].includes(option)) i++;
    i++;
  }
  const sub = args[i];
  if (!sub) return call("", null);
  const rest = args.slice(i + 1);
  const end = rest.indexOf("--");
  const options = end < 0 ? rest : rest.slice(0, end);
  if (sub === "config") return call(sub, configReason(options));
  // An alias can stand for any subcommand, so --no-verify is refused on each.
  if (flagsOf(sub, options).some(isNoVerify))
    return call(sub, `\`git ${sub} --no-verify\` skips the hooks`);
  if (shortNoVerify(sub, options))
    return call(sub, `\`git ${sub} -n\` is --no-verify and skips the hooks`);
  return call(sub, null);
}

/** Subcommands that run hooks, before which the worktree must have them. */
const HOOKED = new Set(["am", "commit", "merge", "push"]);

/** Run git in a folder and give its output, or null when it fails. */
function git(dir: string, ...args: string[]): null | string {
  try {
    const run = Bun.spawnSync(["git", "-C", dir, ...args], {
      env: process.env,
      stderr: "ignore",
    });
    return run.exitCode === 0 ? run.stdout.toString().trim() : null;
  } catch {
    return null;
  }
}

/** Whether a folder exists and holds at least one file. */
const holdsFiles = (path: string) => {
  try {
    return statSync(path).isDirectory() && readdirSync(path).length > 0;
  } catch {
    return false;
  }
};

/** The hooks git would run from a folder: executable files, not the `.sample` templates. */
function hooksIn(path: string): string[] {
  try {
    return readdirSync(path)
      .filter((name) => !name.endsWith(".sample"))
      .map((name) => join(path, name))
      .filter((file) => {
        const info = statSync(file);
        return info.isFile() && (info.mode & 0o111) !== 0;
      });
  } catch {
    return [];
  }
}

/** Whether one of the hooks in a folder was written by a hook manager, by its name in the file. */
const managedBy = (path: string, manager: RegExp) =>
  hooksIn(path).some((file) => {
    try {
      return manager.test(readFileSync(file, "utf8"));
    } catch {
      return false;
    }
  });

/** The command that installs the hooks of a worktree, from what the repository uses. */
export function installCommand(top: string): string {
  const at = `cd ${JSON.stringify(top)} && `;
  if (existsSync(join(top, ".husky"))) {
    const manager =
      existsSync(join(top, "bun.lock")) || existsSync(join(top, "bun.lockb"))
        ? "bun"
        : existsSync(join(top, "pnpm-lock.yaml"))
          ? "pnpm"
          : existsSync(join(top, "yarn.lock"))
            ? "yarn"
            : "npm";
    // Installing the dependencies runs the prepare script, which installs Husky's hooks.
    return existsSync(join(top, "node_modules", ".bin", "husky"))
      ? `${at}node_modules/.bin/husky`
      : `${at}${manager} install`;
  }
  if (
    existsSync(join(top, "lefthook.yml")) ||
    existsSync(join(top, ".lefthook.yml"))
  )
    return `${at}lefthook install`;
  if (existsSync(join(top, ".pre-commit-config.yaml")))
    return `${at}pre-commit install`;
  return `${at}<the repository's own hook install step, from its README or package scripts>`;
}

/**
 * Why a worktree would run no hooks, or null. That is so when core.hooksPath
 * names a folder this worktree lacks or that is empty, or when the
 * repository keeps Husky hooks and none are installed. A folder that is not
 * a repository, or a repository with the default hooks folder, passes.
 */
export function hooksProblem(dir: string): null | string {
  const top = git(dir, "rev-parse", "--show-toplevel");
  if (!top) return null;
  const path = git(dir, "config", "--get", "core.hooksPath");
  if (path === null || path === "") {
    const missing = `so a commit or push here runs no hooks. Install them with \`${installCommand(top)}\`, then run the command again`;
    if (
      holdsFiles(join(top, ".husky")) &&
      !hooksIn(join(top, ".husky", "_")).length
    )
      return `this worktree keeps Husky hooks in .husky and none are installed, ${missing}`;
    // Linked worktrees share the default hooks folder with the main checkout.
    const shared = git(dir, "rev-parse", "--git-path", "hooks");
    const hooks = shared ? resolve(dir, shared) : join(top, ".git", "hooks");
    if (
      (existsSync(join(top, "lefthook.yml")) ||
        existsSync(join(top, ".lefthook.yml"))) &&
      !managedBy(hooks, /lefthook/i)
    )
      return `this repository uses Lefthook and its hooks are not installed, ${missing}`;
    if (
      existsSync(join(top, ".pre-commit-config.yaml")) &&
      !managedBy(hooks, /pre-commit/i)
    )
      return `this repository uses pre-commit and its hooks are not installed, ${missing}`;
    return null;
  }
  const where = path.startsWith("~")
    ? join(homedir(), path.slice(1))
    : isAbsolute(path)
      ? path
      : join(top, path);
  if (hooksIn(where).length) return null;
  return `core.hooksPath is \`${path}\` and this worktree has no hooks there, so a commit or push here runs no hooks. Install them with \`${installCommand(top)}\`, then run the command again`;
}

/** The folder a `cd` goes to: its first word after the options -L, -P, -e, -@ and `--`. */
export function targetOf(args: readonly string[]): string | undefined {
  let i = 0;
  while (i < args.length && /^-[LPe@]+$/.test(args[i]!)) i++;
  if (args[i] === "--") i++;
  return args[i];
}

/** Where the commands run, and how to check a worktree's hooks. */
export interface Context {
  /** The folder the next command runs in, or "" when unknown. */
  dir: string;
  /** Why a worktree would run no hooks: `hooksProblem` unless a test gives another. */
  hooks?: (dir: string) => null | string;
}

/** Why one simple command skips hooks, or null. `stdin` is the text it reads, when the command line gives it. */
function commandReason(
  words: readonly string[],
  depth: number,
  context: Context,
  stdin?: string,
): null | string {
  let k = 0;
  while (k < words.length) {
    const word = words[k]!;
    const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(word);
    if (assignment) {
      const reason = envReason(assignment[1]!, assignment[2]!);
      if (reason) return reason;
      k++;
      continue;
    }
    if (KEYWORDS.has(word)) {
      k++;
      continue;
    }
    const name = word.split("/").at(-1)!;
    if (DECLARE.has(name)) {
      for (const arg of words.slice(k + 1)) {
        const set = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(arg);
        const reason = set && envReason(set[1]!, set[2]!);
        if (reason) return reason;
      }
      return null;
    }
    const takes = WRAPPERS[name];
    if (takes) {
      k++;
      while (k < words.length && words[k]!.startsWith("-")) {
        if (name === "env" && /^(-S|--split-string)$/.test(words[k]!))
          return reasonIn(words[k + 1] ?? "", context, depth + 1);
        k += takes.includes(words[k]!) ? 2 : 1;
      }
      // timeout takes a duration before the command it runs.
      if (name === "timeout") k++;
      continue;
    }
    break;
  }
  const name = (words[k] ?? "").split("/").at(-1)!;
  const args = words.slice(k + 1);
  if (SHELLS.has(name)) {
    const flag = args.findIndex((a) => /^-[a-z]*c[a-z]*$/.test(a));
    if (flag >= 0)
      return reasonIn(args[flag + 1] ?? "", { ...context }, depth + 1);
    // A shell with no script file reads its commands on stdin.
    const script = args.find((a) => !a.startsWith("-"));
    return !script && stdin !== undefined
      ? reasonIn(stdin, { ...context }, depth + 1)
      : null;
  }
  if (name === "eval") return reasonIn(args.join(" "), context, depth + 1);
  if (name === "cd" || name === "pushd") {
    const to = targetOf(args);
    if (!to) context.dir = homedir();
    else if (to.startsWith("~")) context.dir = join(homedir(), to.slice(1));
    else if (context.dir || isAbsolute(to))
      context.dir = resolve(context.dir || "/", to);
    return null;
  }
  if (name === "git") {
    const call = gitCall(args);
    if (call.reason) return call.reason;
    if (HOOKED.has(call.sub) && context.dir) {
      const dir = call.dirs.reduce(
        (at, next) =>
          next.startsWith("~")
            ? join(homedir(), next.slice(1))
            : resolve(at, next),
        context.dir,
      );
      return (context.hooks ?? hooksProblem)(dir);
    }
  }
  return null;
}

/**
 * Why a command line would skip git hooks or turn them off, or would commit
 * or push in a worktree with no hooks installed, or null when it would not.
 * Without a folder in `context`, the worktree is not checked.
 */
export function reasonIn(
  command: string,
  context: Context = { dir: "" },
  depth = 0,
): null | string {
  if (depth > 5) return null;
  const { commands, depths, inputs, nested, owners, piped } = parse(command);
  /** The folder outside each open group, restored when the group ends. */
  const outside: string[] = [];
  const substitutionsOf = (at: number) => {
    for (const [index, inner] of nested.entries())
      if (owners[index] === at) {
        const reason = reasonIn(inner, { ...context }, depth + 1);
        if (reason) return reason;
      }
    return null;
  };
  for (const [at, words] of commands.entries()) {
    const level = depths[at] ?? 0;
    while (outside.length > level) context.dir = outside.pop()!;
    while (outside.length < level) outside.push(context.dir);
    // A substitution runs where its command runs, after the cd before it.
    const inner = substitutionsOf(at);
    if (inner) return inner;
    // What a pipe feeds: the text an echo or printf before it writes.
    const before = commands[at - 1] ?? [];
    const fed = !piped.has(at)
      ? undefined
      : before[0] === "echo"
        ? before.slice(1).join(" ")
        : before[0] === "printf"
          ? printfText(before.slice(1))
          : undefined;
    const reason = commandReason(words, depth, context, inputs.get(at) ?? fed);
    if (reason) return reason;
  }
  while (outside.length) context.dir = outside.pop()!;
  return substitutionsOf(commands.length);
}

/** The text shown when a command is refused: what was wrong and what to do instead. */
export function refusal(reason: string): string {
  return [
    `Refused: ${reason}. A session never commits, pushes, merges or rebases past a repository's git hooks, and never turns them off.`,
    "Run the command without it. When a hook fails, find why it fails and fix that. When you cannot fix it, stop and tell the operator what fails and why.",
    `Rule: no-hook-skip. Docs: ${DOCS}`,
  ].join("\n");
}

if (import.meta.main) {
  let payload: { cwd?: string; tool_input?: { command?: unknown } };
  try {
    payload = JSON.parse(await Bun.stdin.text());
  } catch {
    process.exit(0);
  }
  const command = payload.tool_input?.command;
  const reason =
    typeof command === "string"
      ? reasonIn(command, { dir: payload.cwd ?? process.cwd() })
      : null;
  if (reason) {
    const message = refusal(reason);
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: message,
        },
      }),
    );
    console.error(message);
    process.exit(2);
  }
  process.exit(0);
}
