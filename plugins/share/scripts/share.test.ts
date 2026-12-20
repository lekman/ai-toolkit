import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { addPage, discover, plainSites } from "./home";
import {
  addShare,
  handle,
  hostRefused,
  parseTtl,
  readShares,
  removeShares,
  sessionName,
  sweep,
} from "./share";

const SCRIPT = join(import.meta.dir, "share.ts");
let root: string;
let sessions: string;
let src: string;

beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), "share-test-"));
  root = join(base, "home");
  sessions = join(base, "sessions");
  src = join(base, "src");
  mkdirSync(sessions, { recursive: true });
  mkdirSync(join(src, "report"), { recursive: true });
  writeFileSync(join(src, "shot.png"), "png-bytes");
  writeFileSync(join(src, "report", "index.html"), "<h1>report</h1>");
  writeFileSync(join(src, "notes.txt"), "hello");
  // The file Claude Code keeps for a running session, trimmed to the fields read.
  writeFileSync(
    join(sessions, "4242.json"),
    JSON.stringify({ name: "Emulator", sessionId: "sess-1111-2222" }),
  );
});
afterEach(() => rmSync(join(root, ".."), { force: true, recursive: true }));

const get = (path: string, now?: Date) =>
  handle(new Request(`http://127.0.0.1:8765${path}`), root, now);

test("the session's name comes from its session file, and null when there is none", () => {
  expect(sessionName("sess-1111-2222", sessions)).toBe("Emulator");
  expect(sessionName("someone-else", sessions)).toBeNull();
  expect(sessionName(null, sessions)).toBeNull();
  expect(sessionName("sess-1111-2222", join(sessions, "missing"))).toBeNull();
});

test("add copies the files and records the session and the time", () => {
  process.env.CLAUDE_SESSIONS_DIR = sessions;
  const now = new Date("2026-10-07T09:00:00Z");
  const s = addShare(
    [join(src, "shot.png"), join(src, "report")],
    { now, session: "sess-1111-2222", title: "Emulator screens", ttl: "2h" },
    root,
  );
  expect(s.session).toMatchObject({ id: "sess-1111-2222", name: "Emulator" });
  expect(s.sharedAt).toBe("2026-10-07T09:00:00.000Z");
  expect(s.expiresAt).toBe("2026-10-07T11:00:00.000Z");
  expect(s.files.map((f) => [f.name, f.dir])).toEqual([
    ["shot.png", false],
    ["report", true],
  ]);
  // A copy: removing the original leaves the share whole.
  rmSync(join(src, "shot.png"));
  expect(existsSync(join(root, s.id, "files", "shot.png"))).toBe(true);
  expect(readShares(root).map((x) => x.id)).toEqual([s.id]);
});

test("two paths with the same file name both survive", () => {
  mkdirSync(join(src, "b"));
  writeFileSync(join(src, "b", "notes.txt"), "other");
  const s = addShare(
    [join(src, "notes.txt"), join(src, "b", "notes.txt")],
    { session: "x" },
    root,
  );
  expect(s.files.map((f) => f.name)).toEqual(["notes.txt", "2-notes.txt"]);
});

test("add refuses a path that does not exist, and a bad lifetime", () => {
  expect(() => addShare([join(src, "nope.png")], {}, root)).toThrow(
    "not found",
  );
  expect(() => parseTtl("tomorrow")).toThrow("--ttl");
  expect(parseTtl("30m")).toBe(1_800_000);
  expect(parseTtl("7d")).toBe(604_800_000);
});

test("remove by id, by session, and expired", () => {
  const now = new Date();
  const a = addShare([join(src, "notes.txt")], { now, session: "s-a" }, root);
  const b = addShare([join(src, "notes.txt")], { now, session: "s-b" }, root);
  const old = addShare(
    [join(src, "notes.txt")],
    { now: new Date(now.getTime() - 3 * 3_600_000), session: "s-b", ttl: "1h" },
    root,
  );
  expect(removeShares({ expired: true }, root)).toEqual([old.id]);
  expect(removeShares({ session: "s-b" }, root)).toEqual([b.id]);
  expect(removeShares({ ids: [a.id] }, root)).toEqual([a.id]);
  expect(readShares(root)).toEqual([]);
});

test("the index groups shares under the session that shared them, with the time", async () => {
  process.env.CLAUDE_SESSIONS_DIR = sessions;
  addShare(
    [join(src, "shot.png")],
    {
      now: new Date("2026-10-07T09:00:00Z"),
      session: "sess-1111-2222",
      title: "Emulator screens",
      ttl: "7d",
    },
    root,
  );
  const page = await get("/files", new Date("2026-10-07T10:00:00Z")).text();
  expect(page).toContain(
    "Session <strong>Emulator</strong> <code>sess-111</code>",
  );
  expect(page).toContain("Emulator screens");
  expect(page).toMatch(/Shared \w{3} 7 Oct/);
  expect(page).toContain('<img src="/home/s/');
});

test("files are served, a folder serves its index.html, and nothing outside the share is", async () => {
  const s = addShare(
    [join(src, "notes.txt"), join(src, "report")],
    { session: "x" },
    root,
  );
  expect(await get(`/s/${s.id}/notes.txt`).text()).toBe("hello");
  expect(await get(`/s/${s.id}/report/`).text()).toBe("<h1>report</h1>");
  expect(get(`/s/${s.id}/report`).status).toBe(301);
  expect(get(`/s/${s.id}/..%2Fshare.json`).status).toBe(404);
  expect(get(`/s/${s.id}/%2E%2E/%2E%2E/etc/passwd`).status).toBe(404);
  expect(get(`/s/nope/notes.txt`).status).toBe(404);
  expect(get("/", undefined).status).toBe(200);
  expect(
    handle(new Request("http://x/", { method: "POST" }), root).status,
  ).toBe(405);
});

test("an expired share is no longer served, and the sweep deletes it", async () => {
  const s = addShare(
    [join(src, "notes.txt")],
    { now: new Date("2026-10-01T00:00:00Z"), session: "x", ttl: "1h" },
    root,
  );
  expect(
    get(`/s/${s.id}/notes.txt`, new Date("2026-10-01T02:00:00Z")).status,
  ).toBe(404);
  expect(sweep(root, new Date("2026-10-01T02:00:00Z"))).toEqual([s.id]);
  expect(existsSync(join(root, s.id))).toBe(false);
});

test("the CLI adds, lists and removes without touching the tailnet", () => {
  const env = {
    ...process.env,
    CLAUDE_CODE_SESSION_ID: "sess-1111-2222",
    CLAUDE_SESSIONS_DIR: sessions,
    SHARE_HOME: root,
    SHARE_NO_TAILNET: "1",
  };
  const run = (...args: string[]) =>
    Bun.spawnSync(["bun", SCRIPT, ...args], { env });
  const added = run("add", join(src, "notes.txt"), "--title", "Notes");
  expect(added.exitCode).toBe(0);
  expect(added.stdout.toString()).toContain(
    "Session: Emulator (sess-1111-2222)",
  );
  expect(run("list").stdout.toString()).toContain("Emulator sess-111\tNotes");
  expect(run("remove", "--session").stdout.toString()).toContain("Removed");
  expect(run("list").stdout.toString()).toContain("Nothing is shared.");
  expect(run("add", join(src, "missing")).exitCode).toBe(2);
});

test("a dev server's host refusal is told apart from other answers", () => {
  // Storybook 10.6 answered exactly this to the tailnet name when bound to 127.0.0.1.
  expect(hostRefused({ status: 403, text: "Invalid host" })).toBe(true);
  expect(
    hostRefused({
      status: 403,
      text: "Blocked request. This host is not allowed.",
    }),
  ).toBe(true);
  expect(hostRefused({ status: 403, text: "Forbidden" })).toBe(false);
  expect(hostRefused({ status: 200, text: "<html>" })).toBe(false);
  expect(hostRefused(null)).toBe(false);
});

test("the home page lists services, pages and file shares as cards, under / and /home/", async () => {
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "services-status.json"),
    JSON.stringify([
      {
        backend: 6013,
        checkedAt: "2026-10-07T09:58:00Z",
        code: 200,
        description: "Components",
        folder: "atlas",
        hidden: false,
        key: "6443",
        kind: "Storybook",
        name: "Atlas Storybook",
        up: true,
        url: "https://host.ts.net:6443/",
      },
      {
        backend: 6006,
        checkedAt: "2026-10-07T09:58:00Z",
        code: null,
        description: null,
        folder: null,
        hidden: false,
        key: "6006",
        kind: "Web",
        name: "Port 6006",
        up: false,
        url: "http://host.ts.net:6006/",
      },
      {
        backend: 7400,
        checkedAt: "2026-10-07T09:58:00Z",
        code: 200,
        description: null,
        folder: null,
        hidden: true,
        key: "443",
        kind: "Web",
        name: "Old app",
        up: true,
        url: "https://host.ts.net/",
      },
    ]),
  );
  const s = addShare(
    [join(src, "notes.txt")],
    { session: "x", title: "Notes", ttl: "7d" },
    root,
  );
  const md = join(src, "plan.md");
  writeFileSync(md, "---\nstatus: draft\n---\n# The plan\n\nSome **text**.\n");
  const pg = addPage(md, root, { cwd: "/x", id: null, name: "Atlas" });
  for (const path of ["/", "/home/"]) {
    const home = await get(path).text();
    expect(home).toContain('href="https://host.ts.net:6443/"');
    expect(home).toContain("Atlas Storybook");
    expect(home).toContain(`href="/plans/${pg.slug}.html"`);
    expect(home).toContain(`href="/home/s/${s.id}/"`);
    expect(home).toContain("1 route not answering");
    expect(home).toContain("1 hidden");
    expect(home).not.toContain('href="https://host.ts.net/"');
  }
  expect(get("/home").status).toBe(301);
});

test("a shared page is served under /plans/ and, with the mount stripped, at the root", async () => {
  const md = join(src, "plan.md");
  writeFileSync(md, "# Title\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n");
  const pg = addPage(md, root, { cwd: "/x", id: null, name: null });
  expect(pg.slug).toBe("plan");
  for (const path of ["/plans/plan.html", "/plan.html"]) {
    const html = await get(path).text();
    expect(html).toContain("<title>Title</title>");
    expect(html).toContain("<td>1</td>");
  }
  expect(get("/plans/missing.html").status).toBe(404);
});

test("a page's relative images are copied beside it and served with their type", async () => {
  mkdirSync(join(src, "img"), { recursive: true });
  writeFileSync(
    join(src, "diagram.svg"),
    "<svg xmlns='http://www.w3.org/2000/svg'/>",
  );
  writeFileSync(join(src, "img", "shot one.png"), "png-bytes");
  writeFileSync(join(root, "..", "secret.png"), "secret");
  const md = join(src, "plan.md");
  writeFileSync(
    md,
    "# Images\n\n![Diagram](diagram.svg)\n\n![Shot](img/shot%20one.png)\n\n![Out](../secret.png)\n\n![Gone](missing.png)\n\n<script>alert(1)</script>\n",
  );
  const pg = addPage(md, root, { cwd: "/x", id: null, name: null });
  const html = await get(`/plans/${pg.slug}.html`).text();
  expect(html).toContain(
    '<a href="/plans/plan.assets/diagram.svg"><img src="/plans/plan.assets/diagram.svg" alt="Diagram" loading="lazy"></a>',
  );
  expect(html).toContain('src="/plans/plan.assets/img/shot%20one.png"');
  expect(html).not.toContain('secret.png"');
  expect(html).toContain("<p>Out</p>");
  expect(html).toContain("<p>Gone</p>");
  expect(html).toContain("&#60;script&#62;");
  expect(html).not.toContain("<script>");
  expect(existsSync(join(root, "pages", "plan.assets", "diagram.svg"))).toBe(
    true,
  );
  expect(existsSync(join(root, "pages", "plan.assets", "secret.png"))).toBe(
    false,
  );

  for (const path of [
    "/plans/plan.assets/diagram.svg",
    "/plan.assets/diagram.svg",
  ]) {
    const res = get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
  }
  const png = get("/plans/plan.assets/img/shot%20one.png");
  expect(png.headers.get("content-type")).toBe("image/png");
  expect(await png.text()).toBe("png-bytes");
  expect(get("/plans/plan.assets/..%2F..%2F..%2Fsecret.png").status).toBe(404);
  expect(get("/plans/plan.assets/plan.json").status).toBe(404);
  expect(get("/plans/plan.assets/missing.png").status).toBe(404);
});

test("routes come from tailscale serve status, named from services.json or what answers", async () => {
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "services.json"),
    JSON.stringify({
      "6443": { name: "Atlas Storybook" },
      "443": { hide: true },
    }),
  );
  const status = {
    TCP: {
      "443": { HTTPS: true },
      "6443": { HTTPS: true },
      "6006": { HTTP: true },
    },
    Web: {
      "host.ts.net:443": {
        Handlers: {
          "/": { Proxy: "http://127.0.0.1:7400" },
          "/home": { Proxy: "http://127.0.0.1:8765" },
        },
      },
      "host.ts.net:6443": {
        Handlers: { "/": { Proxy: "http://127.0.0.1:6013" } },
      },
      "host.ts.net:6006": {
        Handlers: { "/": { Proxy: "http://127.0.0.1:6006" } },
      },
    },
  };
  const found = await discover(
    root,
    status,
    async (p) =>
      p === 6006
        ? { code: 200, title: "storybook - Storybook" }
        : p === 6013
          ? { code: 200, title: "x" }
          : { code: 200, title: "Atlas" },
    (p) => (p === 6006 ? "~/Repo/app/.worktrees/feature/packages/ui" : null),
    8765,
  );
  expect(found.map((f) => f.key)).toEqual(["443", "6006", "6443"]);
  expect(found.find((f) => f.key === "443")?.hidden).toBe(true);
  expect(found.find((f) => f.key === "6443")?.name).toBe("Atlas Storybook");
  expect(found.find((f) => f.key === "6006")).toMatchObject({
    kind: "Storybook",
    name: "app · feature/packages/ui",
    url: "http://host.ts.net:6006/",
  });
  expect(found.some((f) => f.backend === 8765)).toBe(false);
});

test("the CLI shares and removes a page, and names a service, without touching the tailnet", () => {
  const env = { ...process.env, SHARE_HOME: root, SHARE_NO_TAILNET: "1" };
  const run = (...args: string[]) =>
    Bun.spawnSync(["bun", SCRIPT, ...args], { env });
  const md = join(src, "plan.md");
  writeFileSync(md, "# The plan\n\n![Shot](shot.png)\n");
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "config.json"),
    JSON.stringify({ publicBase: "https://server.example.com/" }),
  );
  const shared = run("page", md, "--slug", "Questions plan");
  expect(shared.exitCode).toBe(0);
  expect(shared.stdout.toString()).toContain(
    "The plan: https://server.example.com/plans/questions-plan.html",
  );
  expect(existsSync(join(root, "pages", "questions-plan.html"))).toBe(true);
  expect(
    existsSync(join(root, "pages", "questions-plan.assets", "shot.png")),
  ).toBe(true);
  expect(run("unpage", "questions-plan").exitCode).toBe(0);
  expect(existsSync(join(root, "pages", "questions-plan.html"))).toBe(false);
  expect(existsSync(join(root, "pages", "questions-plan.assets"))).toBe(false);
  expect(
    run("name", "6006", "Design", "system", "--description", "Components")
      .exitCode,
  ).toBe(0);
  expect(
    JSON.parse(readFileSync(join(root, "services.json"), "utf8"))["6006"],
  ).toEqual({ name: "Design system", description: "Components" });
  expect(run("name", "abc", "x").exitCode).toBe(2);
});

test("only ports without HTTPS count as plain sites, with every path they serve", () => {
  expect(
    plainSites({
      TCP: {
        "443": { HTTPS: true },
        "5440": {},
        "6006": {},
      },
      Web: {
        "host.ts.net:443": {
          Handlers: { "/": { Proxy: "http://127.0.0.1:7400" } },
        },
        "host.ts.net:6006": {
          Handlers: {
            "/": { Proxy: "http://127.0.0.1:6006" },
            "/docs": { Proxy: "http://127.0.0.1:6007" },
            "/manual": { Path: "/srv/manual" } as object,
          },
        },
      },
    }),
  ).toEqual([
    {
      handlers: [
        { path: "/", proxy: "http://127.0.0.1:6006" },
        { path: "/docs", proxy: "http://127.0.0.1:6007" },
      ],
      other: ["/manual"],
      port: 6006,
    },
  ]);
  expect(plainSites({})).toEqual([]);
});

/**
 * A stand-in for the tailscale command that keeps its serve settings in a
 * file, so a test never changes the machine's own. As the real one does, it
 * refuses a port that is already served with the other scheme.
 */
const FAKE_TAILSCALE = `#!${process.execPath}
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const file = process.env.FAKE_STATE;
const state = JSON.parse(readFileSync(file, "utf8"));
if (args[0] === "status") {
  console.log(JSON.stringify({
    CertDomains: process.env.FAKE_NO_CERTS ? null : ["host.ts.net"],
    Self: { DNSName: "host.ts.net." },
  }));
} else if (args[1] === "status") {
  console.log(JSON.stringify(state));
} else {
  const [, scheme, port] = /^--(https?)=(\\d+)$/.exec(args.find((a) => /^--https?=/.test(a)));
  const https = scheme === "https";
  const key = "host.ts.net:" + port;
  const has = state.TCP[port];
  if (has && !!has.HTTPS !== https) process.exit(1);
  if (args.at(-1) === "off") {
    if (!has) process.exit(1);
    delete state.TCP[port];
    delete state.Web[key];
  } else {
    const fault = https ? process.env.FAKE_HTTPS : process.env.FAKE_HTTP;
    if (fault === "fails") process.exit(1);
    if (fault === "sets nothing") process.exit(0);
    if (fault === "waits") {
      console.error("To enable HTTPS, visit the admin console");
      await Bun.sleep(60_000);
    }
    const path = args.find((a) => a.startsWith("--set-path="))?.slice(11) ?? "/";
    state.TCP[port] = https ? { HTTPS: true } : { HTTP: true };
    state.Web[key] ??= { Handlers: {} };
    state.Web[key].Handlers[path] = { Proxy: args.at(-1) };
  }
  writeFileSync(file, JSON.stringify(state));
}
`;

function fakeTailnet(extra: Record<string, string> = {}) {
  const bin = join(src, "..", "bin");
  const state = join(src, "..", "serve.json");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "tailscale"), FAKE_TAILSCALE);
  chmodSync(join(bin, "tailscale"), 0o755);
  writeFileSync(
    state,
    JSON.stringify({
      TCP: { "443": { HTTPS: true }, "6006": { HTTP: true } },
      Web: {
        "host.ts.net:443": {
          Handlers: { "/home": { Proxy: "http://127.0.0.1:9" } },
        },
        "host.ts.net:6006": {
          Handlers: {
            "/": { Proxy: "http://127.0.0.1:9" },
            "/docs": { Proxy: "http://127.0.0.1:9" },
          },
        },
      },
    }),
  );
  const env: Record<string, string | undefined> = {
    ...process.env,
    FAKE_STATE: state,
    PATH: `${bin}:${process.env.PATH}`,
    SHARE_HOME: root,
    ...extra,
  };
  delete env.SHARE_NO_TAILNET;
  return {
    read: () => JSON.parse(readFileSync(state, "utf8")),
    write: (value: unknown) => writeFileSync(state, JSON.stringify(value)),
    run: (...args: string[]) =>
      Bun.spawnSync([process.execPath, SCRIPT, ...args], { env }),
  };
}

/** Each of these tests starts some ten processes. */
const SLOW = 30_000;

test(
  "secure moves a plain site to HTTPS with its paths, and leaves the rest",
  () => {
    const { read, run } = fakeTailnet();
    const first = run("secure");
    expect(first.exitCode).toBe(0);
    expect(first.stdout.toString()).toContain("https://host.ts.net:6006/");
    const state = read();
    expect(state.TCP).toEqual({
      "443": { HTTPS: true },
      "6006": { HTTPS: true },
    });
    expect(Object.keys(state.Web["host.ts.net:6006"].Handlers)).toEqual([
      "/",
      "/docs",
    ]);
    expect(run("secure").stdout.toString()).toContain(
      "No site is shared over plain HTTP.",
    );
  },
  SLOW,
);

test.each([
  [{ FAKE_HTTPS: "fails" }, "Port 6006 is back on plain HTTP"],
  [{ FAKE_HTTPS: "sets nothing" }, "tailscale did not set port 6006"],
  [
    { FAKE_HTTPS: "waits", SHARE_TAILSCALE_TIMEOUT_MS: "2000" },
    "To enable HTTPS, visit the admin console",
  ],
  [{ FAKE_NO_CERTS: "1" }, "no HTTPS certificate"],
] as Array<[Record<string, string>, string]>)(
  "a site that cannot move stays on HTTP: %o",
  (faults, message) => {
    const { read, run } = fakeTailnet(faults);
    const before = read();
    const result = run("secure");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain(message);
    expect(read()).toEqual(before);
  },
  SLOW,
);

test(
  "a site that could not be put back is reported as off, with the commands that restore it",
  () => {
    const { run } = fakeTailnet({ FAKE_HTTP: "fails", FAKE_HTTPS: "fails" });
    const result = run("secure");
    expect(result.exitCode).toBe(1);
    const said = result.stderr.toString();
    expect(said).toContain("Port 6006 is OFF the tailnet");
    expect(said).not.toContain("plain HTTP:");
    expect(said).toContain(
      "tailscale serve --bg --http=6006 --set-path=/docs http://127.0.0.1:9",
    );
  },
  SLOW,
);

test(
  "a port with a path that is not a proxy is left alone",
  () => {
    const { read, run, write } = fakeTailnet();
    const state = read();
    state.Web["host.ts.net:6006"].Handlers["/manual"] = { Path: "/srv" };
    write(state);
    const result = run("secure");
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("/manual is not a plain proxy");
    expect(read()).toEqual(state);
  },
  SLOW,
);

test(
  "unexpose takes a port off whichever scheme it has, and never the home page's",
  () => {
    const { read, run } = fakeTailnet();
    expect(run("unexpose", "6006").exitCode).toBe(0);
    expect(read().TCP).toEqual({ "443": { HTTPS: true } });
    expect(run("unexpose", "6006").exitCode).toBe(1);
    expect(run("unexpose", "443").exitCode).toBe(2);
    expect(read().TCP).toEqual({ "443": { HTTPS: true } });
  },
  SLOW,
);
