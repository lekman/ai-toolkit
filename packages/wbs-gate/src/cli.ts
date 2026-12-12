#!/usr/bin/env node
import { Commands, DiskFiles } from "./commands";
import { GhIssueReader } from "./drift";

const code = await Commands.run(process.argv.slice(2), {
  err: (line) => console.error(line),
  files: new DiskFiles(),
  issues: new GhIssueReader(),
  now: () => new Date(),
  out: (line) => console.log(line),
});
process.exitCode = code;
