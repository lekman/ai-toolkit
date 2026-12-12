import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname } from "node:path";

import type { IFiles } from "./interfaces";

/** The delivery's files on disk. */
export class DiskFiles implements IFiles {
  /** Add text to the end of a file. */
  append(path: string, text: string): void {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, text);
  }

  /** Make a folder and its parents. */
  mkdir(path: string): void {
    mkdirSync(path, { recursive: true });
  }

  /** The file's text, or null when it does not exist. */
  read(path: string): null | string {
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  }

  /** Replace a file's text, making its folder first when it is missing. */
  write(path: string, text: string): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}
