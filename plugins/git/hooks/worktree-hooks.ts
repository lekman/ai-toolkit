#!/usr/bin/env bun
// Install a repository's git hooks in a worktree that lacks them, before the
// first commit. A worktree whose hooks folder is missing runs no hooks and
// says nothing. It runs at three moments:
//   PostToolUse(Bash): after `git worktree add`, in each new worktree;
//   PostToolUse(EnterWorktree): in the worktree the session moved to;
//   SessionStart: in the folder the session starts in, as `claude --worktree` makes one.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

import { gitCall, hooksProblem, parse } from "./hook-skip-guard.ts";

/** Options of `git worktree add` that take the next word as their value. */
const VALUED = new Set(["-b", "-B", "--reason"]);

/** The folders that a command line adds as worktrees, resolved from `cwd`. */
export function worktreesAdded(command: string, cwd: string): string[] {
  const out: string[] = [];
  let dir = cwd;
  const at = (base: string, to: string) =>
    to.startsWith("~")
      ? join(homedir(), to.slice(1))
      : isAbsolute(to)
        ? to
        : resolve(base, to);
  for (const words of parse(command).commands) {
    const name = (words[0] ?? "").split("/").at(-1);
    if (name === "cd" && words[1]) {
      dir = at(dir, words[1]);
      continue;
    }
    if (name !== "git") continue;
    const call = gitCall(words.slice(1));
    const base = call.dirs.reduce(at, dir);
    const subAt = words.indexOf(call.sub, 1);
    const rest = words.slice(subAt + 1);
    if (call.sub !== "worktree" || rest[0] !== "add") continue;
    for (let i = 1; i < rest.length; i++) {
      const word = rest[i]!;
      if (VALUED.has(word)) {
        i++;
        continue;
      }
      if (word.startsWith("-")) continue;
      out.push(at(base, word));
      break;
    }
  }
  return out;
}

/**
 * The command, as words, that installs a worktree's hooks, or null when the
 * hook manager is not known or not installed. Husky runs only from the
 * worktree's own node_modules, so nothing is fetched from a registry.
 */
export function installArgs(top: string): null | string[] {
  if (existsSync(join(top, ".husky"))) {
    const husky = join(top, "node_modules", ".bin", "husky");
    return existsSync(husky) ? [husky] : null;
  }
  if (
    existsSync(join(top, "lefthook.yml")) ||
    existsSync(join(top, ".lefthook.yml"))
  )
    return ["lefthook", "install"];
  if (existsSync(join(top, ".pre-commit-config.yaml")))
    return ["pre-commit", "install"];
  return null;
}

/** Install the hooks in each new worktree that lacks them, and say what happened to each. */
export function installIn(folders: readonly string[]): string[] {
  const notes: string[] = [];
  for (const given of folders) {
    if (!existsSync(given) || !hooksProblem(given)) continue;
    const top =
      Bun.spawnSync(["git", "-C", given, "rev-parse", "--show-toplevel"], {
        stderr: "ignore",
      })
        .stdout.toString()
        .trim() || given;
    const folder = top;
    const args = installArgs(top);
    if (!args) {
      notes.push(
        `The worktree ${folder} has no hooks installed, and they could not be installed here: ${hooksProblem(folder)}. The hook-skip guard refuses a commit or push there until they are in.`,
      );
      continue;
    }
    let ok: boolean;
    try {
      ok =
        Bun.spawnSync(args, { cwd: folder, stdout: "ignore", stderr: "ignore" })
          .exitCode === 0;
    } catch {
      ok = false;
    }
    notes.push(
      ok && !hooksProblem(folder)
        ? `Installed the git hooks in the new worktree ${folder} with \`${args.join(" ")}\`.`
        : `Could not install the git hooks in ${folder} with \`${args.join(" ")}\`. Install them before the first commit; the hook-skip guard refuses a commit or push there until then.`,
    );
  }
  return notes;
}

/** The folders a hook event asks to check, from its payload. */
export function foldersOf(payload: {
  hook_event_name?: string;
  tool_name?: string;
  cwd?: string;
  tool_input?: { command?: unknown };
  tool_response?: unknown;
}): string[] {
  const cwd = payload.cwd ?? process.cwd();
  if (payload.hook_event_name === "SessionStart") return [cwd];
  if (payload.tool_name === "EnterWorktree") {
    const response = (payload.tool_response ?? {}) as Record<string, unknown>;
    const path = [response.worktreePath, response.path].find(
      (p): p is string => typeof p === "string" && p.length > 0,
    );
    return [path ?? cwd];
  }
  const command = payload.tool_input?.command;
  return typeof command === "string" && /\bworktree\b/.test(command)
    ? worktreesAdded(command, cwd)
    : [];
}

if (import.meta.main) {
  try {
    const payload = JSON.parse(await Bun.stdin.text()) as Parameters<
      typeof foldersOf
    >[0];
    const notes = installIn(foldersOf(payload));
    if (notes.length)
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: payload.hook_event_name ?? "PostToolUse",
            additionalContext: notes.join("\n"),
          },
        }),
      );
  } catch {
    // Nothing to install, or nothing to read; the guard still checks before a commit.
  }
  process.exit(0);
}
