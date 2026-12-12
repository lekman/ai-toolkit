import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import type { IRepo } from "./interfaces";

/** A repository on disk, read through git so untracked copies and build output are left out. */
export class GitRepo implements IRepo {
  /** The repository's root folder. */
  constructor(private readonly root: string) {}

  /** Every tracked file, from git ls-files. */
  files(): string[] {
    const out = execFileSync("git", ["ls-files", "-z"], {
      cwd: this.root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return out.split("\0").filter(Boolean);
  }

  /** The origin remote's repository name, or the folder's name. */
  name(): string {
    try {
      const url = execFileSync("git", ["remote", "get-url", "origin"], {
        cwd: this.root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      return basename(url).replace(/\.git$/, "");
    } catch {
      return basename(resolve(this.root));
    }
  }

  /** A file's text, or null. */
  read(path: string): null | string {
    try {
      return readFileSync(join(this.root, path), "utf8");
    } catch {
      return null;
    }
  }
}
