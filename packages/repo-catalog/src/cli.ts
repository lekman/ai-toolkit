#!/usr/bin/env node
import { DiskCatalogStore } from "./catalog";
import { Commands } from "./commands";
import { GitRepo } from "./inventory";

const code = await Commands.run(process.argv.slice(2), {
  env: process.env,
  err: (line) => console.error(line),
  out: (line) => console.log(line),
  repo: (dir) => new GitRepo(dir),
  store: new DiskCatalogStore(),
});
process.exit(code);
