#!/usr/bin/env python3
"""Draw, check and render SVG diagrams to the diagrams:draw skill's values.

As a library, imported by a generator script:

    import sys; sys.path.insert(0, "<plugin>/scripts")
    from diagram import svg, text, box, STYLE, HEAT_STYLE
    svg("out/workflow.svg", 420, "Title", "One sentence.", body)

From the command line:

    diagram.py check <file.svg|file.html>...
                                          lint each file against the rule; for
                                          a step-through page, also run its
                                          checks in a headless browser
    diagram.py render <file.svg|file.html> [--out DIR]
                                          write <name>-light.png and
                                          <name>-dark.png to look at, or one
                                          pair for each step of a page

Python 3.8 or later, standard library only. Rendering uses Quick Look on
macOS, else Chrome or Chromium, else rsvg-convert.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from xml.sax.saxutils import escape as e

FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif'

# The shared classes. Light values first, dark values in the media block.
# t: title, d: description, s: small text, bh: band heading, lb: box label,
# loose/ql: loose labels, ln: arrow line, dash: dashed line, ah: arrow head,
# band: band, nb/nl: neutral box and its label, b1-3/l1-3/f1-3: the three
# colours' box, label and solid fill, nc: number in a circle, land: map outline.
STYLE = f"""<style>
svg{{font-family:{FONT}}}
.t{{font-size:20px;font-weight:700;fill:#1f2328}}
.d{{font-size:15px;fill:#32383f}}
.s{{font-size:14px;fill:#32383f}}
.bh{{font-size:18px;font-weight:700;fill:#1f2328}}
.lb{{font-size:12.5px;font-weight:700;letter-spacing:1.2px}}
.loose{{font-size:14px;fill:#6f7780}} .ql{{fill:#6f7780}}
.ln{{stroke:#6f7780;stroke-width:2.5;fill:none}}
.dash{{stroke-dasharray:7 5}}
.ah{{fill:#6f7780}}
.band{{fill:#f6f8fa;stroke:#d0d7de;stroke-width:1.5}}
.nb{{fill:#f6f8fa;stroke:#8c959f;stroke-width:2}} .nl{{fill:#57606a}} .f0{{fill:#57606a}}
.b1{{fill:#ddf4ff;stroke:#0969da;stroke-width:2}} .l1{{fill:#0550ae}} .f1{{fill:#0969da}}
.b2{{fill:#fff8c5;stroke:#9a6700;stroke-width:2}} .l2{{fill:#7d4e00}} .f2{{fill:#9a6700}}
.b3{{fill:#dafbe1;stroke:#1a7f37;stroke-width:2}} .l3{{fill:#116329}} .f3{{fill:#1a7f37}}
.nc{{font-size:14px;font-weight:700;fill:#ffffff}}
.land{{fill:#f6f8fa;stroke:#8c959f;stroke-width:1.5}}
@media (prefers-color-scheme: dark){{
.t,.bh{{fill:#f0f6fc}} .d,.s{{fill:#d1d9e0}} .loose,.ql{{fill:#9198a1}}
.ln{{stroke:#9198a1}} .ah{{fill:#9198a1}}
.band{{fill:#151b23;stroke:#3d444d}}
.nb,.land{{fill:#151b23;stroke:#656d76}} .nl{{fill:#9198a1}} .f0{{fill:#656d76}}
.b1{{fill:#121d2f;stroke:#4493f8}} .l1{{fill:#79c0ff}} .f1{{fill:#4493f8}}
.b2{{fill:#2a2111;stroke:#d29922}} .l2{{fill:#e3b341}} .f2{{fill:#d29922}}
.b3{{fill:#12261e;stroke:#3fb950}} .l3{{fill:#56d364}} .f3{{fill:#3fb950}}
.nc{{fill:#0d1117}}
}}
</style>"""

# The heatmap's classes: h1-h5 are the scale's steps, cv the value, cx the
# value on step 5, cn a note number, out a standout outline, rl a row name,
# nt a note's first line, sc the scale's range labels.
HEAT_STYLE = """<style>
.rl{font-size:15px;fill:#32383f}
.nt{font-size:14px;font-weight:700;fill:#1f2328}
.cv{font-size:14px;font-weight:700;fill:#1f2328}
.cn{font-size:12px;font-weight:700;fill:#1f2328}
.h1{fill:#ddf4ff} .h2{fill:#b6e3ff} .h3{fill:#80ccff} .h4{fill:#54aeff} .h5{fill:#0550ae}
.cx{fill:#ffffff}
.out{fill:none;stroke:#1f2328;stroke-width:2.5}
.sc{font-size:12px;fill:#6f7780}
@media (prefers-color-scheme: dark){
.rl{fill:#d1d9e0} .nt,.cv,.cn{fill:#f0f6fc}
.h1{fill:#121d2f} .h2{fill:#0c2d6b} .h3{fill:#0d419d} .h4{fill:#1158c7} .h5{fill:#79c0ff}
.cx{fill:#0d1117}
.out{stroke:#f0f6fc}
.sc{fill:#9198a1}
}
</style>"""

# An arrow head for marker-end="url(#a)" and marker-start (reversed).
DEFS = ('<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" '
        'markerHeight="7" orient="auto-start-reverse"><path class="ah" d="M0,0 L10,5 L0,10 z"/>'
        '</marker></defs>')


def svg(path, height, title, desc, body, extra_style=""):
    """Write a 900 wide SVG with the shared styles, a title and a description."""
    key = re.sub(r"[^a-z0-9]+", "-", os.path.splitext(os.path.basename(path))[0].lower()).strip("-") or "d"
    doc = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 {height}" role="img" '
           f'aria-labelledby="{key}-title {key}-desc">'
           f'<title id="{key}-title">{e(title)}</title><desc id="{key}-desc">{e(desc)}</desc>'
           f'{STYLE}{extra_style}{DEFS}{body}</svg>\n')
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(doc)


def text(x, y, cls, s, anchor=None):
    a = f' text-anchor="{anchor}"' if anchor else ""
    return f'<text x="{x}" y="{y}" class="{cls}"{a}>{e(str(s))}</text>'


def box(x, y, colour, label, title, lines, num=None, w=250, h=124):
    """A box: colour 1-3, or 0 for neutral; a label in capitals, a title and up to two lines."""
    out = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" class="{"nb" if colour == 0 else f"b{colour}"}"/>'
    lx = x + 18
    if num is not None:
        out += f'<circle cx="{x + 24}" cy="{y + 24}" r="13" class="f{colour}"/>'
        out += f'<text x="{x + 24}" y="{y + 29}" class="nc" text-anchor="middle">{num}</text>'
        lx = x + 46
    out += text(lx, y + 29, f'lb {"nl" if colour == 0 else f"l{colour}"}', label.upper())
    out += text(x + 18, y + 64, "t", title)
    for i, line in enumerate(lines):
        out += text(x + 18, y + 90 + i * 20, "d", line)
    return out


def arrow(points, dashed=False):
    """A line through the points with a head at the end: [(x, y), ...]."""
    d = "M" + " L".join(f"{x},{y}" for x, y in points)
    return f'<path class="ln{" dash" if dashed else ""}" marker-end="url(#a)" d="{d}"/>'


# ---- check ----

DARK = re.compile(r"@media\s*\(prefers-color-scheme:\s*dark\)")


def check(path):
    """The ways the file breaks the rule, as a list of strings."""
    if path.lower().endswith(".html"):
        return check_page(path)
    s = open(path, encoding="utf-8").read()
    problems = []
    m = re.search(r"<svg\b[^>]*>", s)
    if not m:
        return ["no <svg> element"]
    vb = re.search(r'viewBox="\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*"', m.group(0))
    if not vb:
        problems.append("the <svg> element has no viewBox starting at 0 0")
    elif float(vb.group(1)) != 900:
        problems.append(f"the viewBox is {vb.group(1)} wide, not 900")
    if not re.search(r"<title\b", s):
        problems.append("no <title> element")
    if not re.search(r"<desc\b", s):
        problems.append("no <desc> element")
    if not DARK.search(s):
        problems.append("no prefers-color-scheme: dark block in the styles")
    sizes = [float(x) for x in re.findall(r"font-size\s*:\s*([\d.]+)px", s)]
    sizes += [float(x) for x in re.findall(r'font-size="([\d.]+)(?:px)?"', s)]
    small = sorted({x for x in sizes if x < 12})
    if small:
        problems.append("text smaller than 12px: " + ", ".join(f"{x:g}px" for x in small))
    if re.search(r"<script\b", s, re.I):
        problems.append("a <script> element")
    if re.search(r"<image\b", s, re.I):
        problems.append("an <image> element")
    refs = re.findall(r'\bhref\s*=\s*["\']([^"\']*)["\']', s)
    refs += re.findall(r"url\(\s*['\"]?([^'\")]*)", s)
    if "@import" in s or any(r.strip() and not r.strip().startswith("#") for r in refs):
        problems.append("a reference to an external file")
    if "font-family" in s and "-apple-system" not in s and "system-ui" not in s:
        problems.append("a font family other than the system font stack")
    return problems


# ---- step-through pages ----

PAGE_LIMIT = 60_000  # bytes: a page that fits inline in a blog post


def check_page(path):
    """The ways a step-through page breaks the rule, as a list of strings."""
    s = open(path, encoding="utf-8").read()
    problems = []
    size = len(s.encode("utf-8"))
    if size > PAGE_LIMIT:
        problems.append(f"the page is {size // 1000} KB, more than {PAGE_LIMIT // 1000} KB")
    if "data-step-through" not in s:
        problems.append("no data-step-through element: copy the example page and its engine")
    if not re.search(r"<title\b", s):
        problems.append("no <title> element in the page")
    fig = re.search(r"<svg\b.*?</svg>", s, re.S)
    if not fig:
        problems.append("no <svg> figure")
    else:
        for p in check_svg_text(fig.group(0)):
            if "dark block" not in p and "font family" not in p:
                problems.append("figure: " + p)
    if not DARK.search(s):
        problems.append("no prefers-color-scheme: dark block in the styles")
    sizes = [float(x) for x in re.findall(r"font-size\s*:\s*([\d.]+)px", s)]
    small = sorted({x for x in sizes if x < 12})
    if small:
        problems.append("text smaller than 12px: " + ", ".join(f"{x:g}px" for x in small))
    tags, refs = page_resources(s)
    refs += re.findall(r"url\(\s*['\"]?([^'\")]*)", s)
    if "@import" in s or tags & {"link", "iframe", "img", "object", "embed"} or \
            any(r.strip() and not r.strip().startswith("#") for r in refs):
        problems.append("a reference to an external file")
    if re.search(r"\b(fetch|XMLHttpRequest|WebSocket|EventSource)\b", s):
        problems.append("a network call in the script")
    if "-apple-system" not in s and "system-ui" not in s:
        problems.append("a font family other than the system font stack")
    result = page_test(path)
    if result is None:
        problems.append("no Chrome or Chromium found, so the page's own checks could not run")
    else:
        problems += result.get("failures", [])
    return problems


def page_resources(s):
    """The tag names in a page, and every src value, quoted or not, read by an HTML parser."""
    from html.parser import HTMLParser

    class Collect(HTMLParser):
        def __init__(self):
            super().__init__()
            self.tags, self.srcs = set(), []

        def handle_starttag(self, tag, attrs):
            self.tags.add(tag)
            self.srcs += [v or "" for k, v in attrs if k == "src"]

        handle_startendtag = handle_starttag

    c = Collect()
    c.feed(s)
    return c.tags, c.srcs


def check_svg_text(svg_text):
    """Run the SVG lint on a figure held in a page."""
    with tempfile.NamedTemporaryFile("w", suffix=".svg", delete=False, encoding="utf-8") as f:
        f.write(svg_text)
    try:
        return check(f.name)
    finally:
        os.remove(f.name)


def page_test(path):
    """Load the page with #test in headless Chrome and return its result, or None without Chrome."""
    exe = chrome()
    if not exe:
        return None
    url = "file://" + os.path.abspath(path) + "#test&static"
    run = subprocess.run([exe, "--headless=new", "--disable-gpu", "--virtual-time-budget=3000",
                          "--window-size=960,900", "--dump-dom", url], capture_output=True, text=True, check=False)
    m = re.search(r'<pre id="st-test"[^>]*>(.*?)</pre>', run.stdout, re.S)
    if not m or not m.group(1).strip():
        return {"failures": ["the page's checks did not run: the script failed to load or has an error"]}
    import html
    import json
    return json.loads(html.unescape(m.group(1)))


def render_page(path, out_dir):
    """One light and one dark screenshot for each step of a step-through page."""
    exe = chrome()
    if not exe:
        sys.exit("render: a step-through page needs Chrome or Chromium to render.")
    result = page_test(path)
    steps = result.get("steps", 0)
    if not steps:
        sys.exit("render: " + "; ".join(result.get("failures", ["the page reports no steps"])))
    height = int(result.get("height", 900)) + 40
    stem = os.path.splitext(os.path.basename(path))[0]
    os.makedirs(out_dir, exist_ok=True)
    made = []
    for n in range(steps):
        for theme in ("light", "dark"):
            png = os.path.join(out_dir, f"{stem}-step{n + 1}-{theme}.png")
            if os.path.exists(png):
                os.remove(png)
            url = f"file://{os.path.abspath(path)}#step={n}&theme={theme}&static"
            run = subprocess.run([exe, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                                  f"--screenshot={png}", f"--window-size=960,{height}", url],
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
            if run.returncode != 0 or not os.path.exists(png):
                sys.exit(f"render: Chrome did not write step {n + 1} ({theme}) of {path}")
            made.append(png)
    return made


# ---- render ----

def dark_blocks(s):
    """The (start, end, inner start, inner end) of each dark media block, by balanced braces."""
    out = []
    for m in DARK.finditer(s):
        i = s.find("{", m.end())
        if i < 0:
            continue
        depth, j = 0, i
        while j < len(s):
            if s[j] == "{":
                depth += 1
            elif s[j] == "}":
                depth -= 1
                if depth == 0:
                    break
            j += 1
        out.append((m.start(), j + 1, i + 1, j))
    return out


def themed(s, theme):
    """The SVG fixed to one theme: dark rules removed, or applied on a dark page."""
    for start, end, inner_start, inner_end in reversed(dark_blocks(s)):
        keep = "" if theme == "light" else s[inner_start:inner_end]
        s = s[:start] + keep + s[end:]
    if theme == "light":
        return s
    return re.sub(r"(<svg\b[^>]*>)", r'\1<rect x="-5000" y="-5000" width="10000" height="10000" fill="#0d1117"/>', s, count=1)


def chrome():
    for name in ("google-chrome", "chromium", "chromium-browser", "chrome"):
        if shutil.which(name):
            return shutil.which(name)
    mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    return mac if os.path.exists(mac) else None


def render_one(src, png, width, height):
    if sys.platform == "darwin" and shutil.which("qlmanage"):
        out = os.path.dirname(png)
        subprocess.run(["qlmanage", "-t", "-s", "1800", "-o", out, src],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        made = os.path.join(out, os.path.basename(src) + ".png")
        if os.path.exists(made):
            os.replace(made, png)
            return "Quick Look"
    exe = chrome()
    if exe:
        subprocess.run([exe, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                        f"--screenshot={png}", f"--window-size={int(width)},{int(height)}",
                        "file://" + os.path.abspath(src)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        if os.path.exists(png):
            return "Chrome"
    if shutil.which("rsvg-convert"):
        subprocess.run(["rsvg-convert", "-w", "1800", "-o", png, src], check=False)
        if os.path.exists(png):
            return "rsvg-convert"
    return None


def render(path, out_dir):
    if path.lower().endswith(".html"):
        return render_page(path, out_dir)
    s = open(path, encoding="utf-8").read()
    vb = re.search(r'viewBox="\s*0\s+0\s+([\d.]+)\s+([\d.]+)', s)
    width, height = (float(vb.group(1)), float(vb.group(2))) if vb else (900, 600)
    stem = os.path.splitext(os.path.basename(path))[0]
    os.makedirs(out_dir, exist_ok=True)
    made = []
    with tempfile.TemporaryDirectory() as tmp:
        for theme in ("light", "dark"):
            src = os.path.join(tmp, f"{stem}-{theme}.svg")
            with open(src, "w", encoding="utf-8") as f:
                f.write(themed(s, theme))
            png = os.path.join(out_dir, f"{stem}-{theme}.png")
            if os.path.exists(png):
                os.remove(png)
            tool = render_one(src, png, width, height)
            if not tool:
                sys.exit("render: no renderer found. Install Chrome or rsvg-convert, or open the SVG in a browser.")
            made.append(png)
    return made


def main(argv):
    if len(argv) < 2 or argv[0] not in ("check", "render"):
        sys.exit(__doc__)
    if argv[0] == "check":
        failed = 0
        for path in argv[1:]:
            problems = check(path)
            if problems:
                failed += 1
                print(f"{path}:")
                for p in problems:
                    print(f"  - {p}")
            else:
                print(f"{path}: ok")
        sys.exit(1 if failed else 0)
    args = argv[1:]
    out = None
    if "--out" in args:
        i = args.index("--out")
        out = args[i + 1]
        del args[i:i + 2]
    for path in args:
        for png in render(path, out or os.path.dirname(os.path.abspath(path))):
            print(png)


if __name__ == "__main__":
    main(sys.argv[1:])
