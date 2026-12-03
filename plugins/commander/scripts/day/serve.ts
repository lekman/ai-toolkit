#!/usr/bin/env bun
/**
 * serve — the archive of day pages as a site on 127.0.0.1, for
 * `share.ts expose` to put on the tailnet. It serves files under one
 * folder and nothing else.
 *
 * Usage: bun serve.ts <folder> <port>
 */
import { existsSync, statSync } from "node:fs";
import { join, normalize, resolve, sep } from "node:path";

/** The file a request path names under a root, or null when it leaves the root or is not there. */
export function fileFor(root: string, pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const base = resolve(root);
  const target = resolve(join(base, normalize(decoded)));
  if (target !== base && !target.startsWith(base + sep)) return null;
  if (!existsSync(target)) return null;
  const file = statSync(target).isDirectory()
    ? join(target, "index.html")
    : target;
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

if (import.meta.main) {
  const [root, port] = process.argv.slice(2);
  if (!root || !Number(port)) {
    console.error("usage: bun serve.ts <folder> <port>");
    process.exit(2);
  }
  Bun.serve({
    hostname: "127.0.0.1",
    port: Number(port),
    fetch(request) {
      const url = new URL(request.url);
      const file = fileFor(root, url.pathname);
      if (!file) return new Response("Not found", { status: 404 });
      // A folder without its closing slash would break the page's relative links.
      if (
        file.endsWith("index.html") &&
        !/(\/|index\.html)$/.test(url.pathname)
      )
        return Response.redirect(`${url.pathname}/`, 302);
      return new Response(Bun.file(file), {
        headers: { "Cache-Control": "no-cache" },
      });
    },
  });
}
