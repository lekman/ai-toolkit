// Tests for theme.py. Each test points SLIDESHOW_THEMES at a scratch folder,
// so no test reads or writes the themes on this machine.
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "theme.py");
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "theme-test-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(...args: string[]) {
  const p = Bun.spawnSync(["python3", SCRIPT, ...args], {
    env: { ...process.env, SLIDESHOW_THEMES: join(dir, "themes") },
  });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

const base = (over: Record<string, unknown> = {}) => ({
  name: "Acme",
  slug: "acme",
  match: [join(dir, "work")],
  colors: {
    background: "#ffffff",
    text: "#111111",
    muted: "#5a5f69",
    accent: "#0057b8",
    chart: ["#0057b8", "#5a5f69"],
    dark: {
      background: "#0b1f3a",
      text: "#ffffff",
      muted: "#b7c2d3",
      accent: "#4da3ff",
    },
  },
  fonts: {
    heading: { stack: "Arial, sans-serif" },
    body: { stack: "Arial, sans-serif" },
  },
  logo: { light: "logo.svg" },
  ...over,
});

function theme(t: Record<string, unknown>, files: Record<string, string> = {}) {
  const d = join(dir, "themes", String(t.slug));
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "theme.json"), JSON.stringify(t));
  for (const [name, body] of Object.entries({
    "logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
    ...files,
  }))
    writeFileSync(join(d, name), body);
}

test("a local theme is listed and found by name and by folder", () => {
  theme(base());
  mkdirSync(join(dir, "work", "sub"), { recursive: true });
  expect(run("list").out).toContain("acme\tAcme\tlocal");
  expect(run("resolve", "ACME").code).toBe(0);
  const r = run("resolve", "--cwd", join(dir, "work", "sub"));
  expect(r.code).toBe(0);
  expect(r.out).toContain("acme");
});

test("a folder no theme matches exits 3", () => {
  theme(base());
  expect(run("resolve", "--cwd", tmpdir()).code).toBe(3);
});

test("the longest matching folder wins", () => {
  theme(base());
  theme(
    base({
      slug: "acme-labs",
      name: "Acme Labs",
      match: [join(dir, "work", "labs")],
    }),
  );
  mkdirSync(join(dir, "work", "labs"), { recursive: true });
  expect(run("resolve", "--cwd", join(dir, "work", "labs")).out).toContain(
    "acme-labs",
  );
});

test("css defines the variables and embeds the logo", () => {
  theme(base());
  const r = run("css", "acme");
  expect(r.code).toBe(0);
  expect(r.out).toContain("--th-background: #ffffff;");
  expect(r.out).toContain("--th-dark-accent: #4da3ff;");
  expect(r.out).toContain("--th-chart-2: #5a5f69;");
  expect(r.out).toContain("--th-font-heading: Arial, sans-serif;");
  expect(r.out).not.toContain("--th-font-heading-weight");
  theme(
    base({
      slug: "weighted",
      fonts: { ...base().fonts, heading: { stack: "Arial", weight: 400 } },
    }),
  );
  expect(run("css", "weighted").out).toContain(
    "--th-font-heading-weight: 400;",
  );
  expect(r.out).toContain("--th-logo-light: url(data:image/svg+xml;base64,");
});

test("check passes a good theme and fails low contrast", () => {
  theme(base());
  expect(run("check", "acme").code).toBe(0);
  theme(base({ slug: "pale", colors: { ...base().colors, muted: "#cccccc" } }));
  const r = run("check", "pale");
  expect(r.code).toBe(1);
  expect(r.out).toContain("PROBLEM: muted on background");
});

test("check fails an embedded font with no licence, and a missing logo", () => {
  theme(
    base({
      fonts: { ...base().fonts, embed: [{ family: "X", file: "x.woff2" }] },
      logo: { light: "missing.svg" },
    }),
    { "x.woff2": "font" },
  );
  const r = run("check", "acme");
  expect(r.code).toBe(1);
  expect(r.out).toContain("font X: no licence named");
  expect(r.out).toContain("logo file missing: missing.svg");
});

test("dark content slides need dark chart, positive and negative colours that show", () => {
  theme(base({ contentSlides: "dark" }));
  const r = run("check", "acme");
  expect(r.code).toBe(1);
  expect(r.out).toContain("colors.dark needs chart");
  const dark = {
    ...base().colors.dark,
    chart: ["#4da3ff", "#13294b"],
    positive: "#6fdc8c",
    negative: "#ff8a80",
  };
  theme(
    base({
      slug: "night",
      contentSlides: "dark",
      colors: { ...base().colors, dark },
    }),
  );
  const n = run("check", "night");
  expect(n.code).toBe(1);
  expect(n.out).toContain("dark chart colour 2 #13294b");
  expect(run("css", "night").out).toContain("--th-dark-chart-1: #4da3ff;");
  const deck = join(dir, "night.html");
  writeFileSync(deck, "<style>h1{color:#13294b}</style>");
  expect(run("audit", deck, "night").code).toBe(0);
});

test("audit reports colours and fonts outside the theme", () => {
  theme(base());
  const deck = join(dir, "deck.html");
  writeFileSync(
    deck,
    `<style>/* THEME START */:root{--th-accent:#0057b8}/* THEME END */
     h1{color:#0057b8;font-family:var(--th-font-heading)} p{color:#ff00aa;font-family:"Comic Sans MS"}
     .logo{background:url(data:image/png;base64,AAAA#123456)}</style>`,
  );
  const r = run("audit", deck, "acme");
  expect(r.code).toBe(1);
  expect(r.out).toContain("#ff00aa");
  expect(r.out).toContain("comic sans ms");
  expect(r.out).not.toContain("#0057b8 (");
});

test("from-pptx ranks themes by the layouts their masters hold", () => {
  const file = join(dir, "deck.pptx");
  const py = `
import zipfile, sys
th = lambda name, acc: f'<a:theme xmlns:a="x" name="{name}"><a:clrScheme><a:accent1><a:srgbClr val="{acc}"/></a:accent1></a:clrScheme><a:majorFont><a:latin typeface="H"/></a:majorFont><a:minorFont><a:latin typeface="B"/></a:minorFont></a:theme>'
rel = lambda theme, n: '<Relationships>' + ''.join(f'<Relationship Target="../slideLayouts/slideLayout{i}.xml"/>' for i in range(n)) + f'<Relationship Target="../theme/{theme}.xml"/></Relationships>'
with zipfile.ZipFile(sys.argv[1], "w") as z:
    z.writestr("ppt/theme/theme1.xml", th("Office Theme", "4472C4"))
    z.writestr("ppt/theme/theme2.xml", th("Brand", "374594"))
    z.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", rel("theme1", 1))
    z.writestr("ppt/slideMasters/_rels/slideMaster2.xml.rels", rel("theme2", 6))
`;
  expect(Bun.spawnSync(["python3", "-c", py, file]).exitCode).toBe(0);
  const out = JSON.parse(run("from-pptx", file).out);
  expect(out.themes.map((t: { name: string }) => t.name)).toEqual([
    "Brand",
    "Office Theme",
  ]);
  expect(out.colors.accent1).toBe("#374594");
  expect(out.fonts.heading).toBe("H");
});

test("audit finds rgb, hsl and named colours, and fonts in the font shorthand", () => {
  theme(
    base({
      fonts: {
        heading: { stack: '"Geist Mono", monospace' },
        body: { stack: "Arial, sans-serif" },
      },
    }),
  );
  const deck = join(dir, "deck.html");
  writeFileSync(
    deck,
    `<style>p{color:rgb(255,0,170)} i{color:hsl(0, 100%, 50%)} b{background:orange}
     a{color:rgb(0 87 184)} q{font:italic 24px/1.2 "Comic Sans MS", serif} s{font-family:Geist}
     u{font:400 20px var(--th-font-body)} .x{background-color:var(--th-accent)}</style>`,
  );
  const r = run("audit", deck, "acme");
  expect(r.code).toBe(1);
  for (const x of ["#ff00aa", "#ff0000", "#ffa500", "comic sans ms", "geist"])
    expect(r.out).toContain(x);
  expect(r.out).not.toContain("#0057b8 (");
});

test("check finds dark text on a dark surface, missing dark roles, and scheme-relative addresses", () => {
  const dark = {
    ...base().colors.dark,
    background: "#000000",
    surface: "#ffffff",
  };
  theme(base({ colors: { ...base().colors, dark } }), {
    "logo.svg":
      "<svg xmlns='http://www.w3.org/2000/svg'><image href='//cdn.example/m.png'/></svg>",
  });
  const r = run("check", "acme");
  expect(r.out).toContain("PROBLEM: dark text on dark surface");
  expect(r.out).toContain("logo.svg refers to a remote address");
  theme(
    base({
      slug: "thin",
      contentSlides: "dark",
      colors: {
        ...base().colors,
        dark: { chart: ["#4da3ff"], positive: "#6fdc8c", negative: "#ff8a80" },
      },
    }),
  );
  expect(run("check", "thin").out).toContain("colors.dark needs background");
});

test("audit passes a deck that keeps to the theme", () => {
  theme(base());
  const deck = join(dir, "deck.html");
  writeFileSync(
    deck,
    "<style>h1{color:var(--th-accent);font-family:var(--th-font-heading)}</style>",
  );
  expect(run("audit", deck, "acme").code).toBe(0);
});
