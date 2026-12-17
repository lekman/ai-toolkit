#!/usr/bin/env bun
/**
 * serve — the archive of day pages as a site on 127.0.0.1, for
 * `share.ts expose` to put on the tailnet. It serves files under one
 * folder and nothing else. /brief/ and /wrap/ are fixed addresses that
 * redirect to the newest page of that kind, so a bookmark stays current.
 *
 * Usage: bun serve.ts <folder> <port>
 */
import { existsSync, statSync } from "node:fs";
import { join, normalize, resolve, sep } from "node:path";

import { readEntries } from "./archive.ts";

/**
 * Where a fixed address leads: "/brief" or "/wrap" gives the path of the
 * newest archived page of that kind, by the day it is about and then by
 * when it was made. Null for any other path, or when there is no such page.
 */
export function latestFor(root: string, pathname: string): string | null {
  const type = /^\/(brief|wrap)\/?$/.exec(pathname)?.[1];
  if (!type) return null;
  const [newest] = readEntries(root)
    .filter(
      (e) =>
        e.type === type &&
        typeof e.name === "string" &&
        /^[\w.-]+$/.test(e.name),
    )
    .sort(
      (a, b) =>
        String(b.date).localeCompare(String(a.date)) ||
        b.name.localeCompare(a.name),
    );
  return newest ? `/${newest.name}/` : null;
}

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

/**
 * The answer to a request. A redirect keeps the query, because the brief
 * reads its filter from it.
 */
export function answer(root: string, url: URL): Response {
  const latest = latestFor(root, url.pathname);
  if (latest)
    return new Response(null, {
      status: 302,
      headers: { Location: latest + url.search, "Cache-Control": "no-store" },
    });
  const file = fileFor(root, url.pathname);
  if (!file) return new Response("Not found", { status: 404 });
  // A folder without its closing slash would break the page's relative links.
  if (file.endsWith("index.html") && !/(\/|index\.html)$/.test(url.pathname))
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.pathname}/${url.search}` },
    });
  return new Response(Bun.file(file), {
    headers: { "Cache-Control": "no-cache" },
  });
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
    fetch: (request) => answer(root, new URL(request.url)),
  });
}
