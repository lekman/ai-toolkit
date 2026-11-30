import { describe, expect, test } from "bun:test";

import { frontMatter, inline, renderMarkdown } from "./markdown.ts";

describe("frontMatter", () => {
  test("reads simple keys and drops the block", () => {
    const { meta, body } = frontMatter(
      "---\nstatus: draft\ntype: document\n---\n# Title\n",
    );
    expect(meta).toEqual({ status: "draft", type: "document" });
    expect(body).toBe("# Title\n");
  });
  test("leaves text without front matter alone", () => {
    expect(frontMatter("# Title").body).toBe("# Title");
  });
});

describe("inline", () => {
  test("code stays literal, HTML is escaped", () => {
    expect(inline("Run `a <b> **c**` and <script>")).toBe(
      "Run <code>a &#60;b&#62; **c**</code> and &#60;script&#62;",
    );
  });
  test("bold, italic and links", () => {
    expect(inline("**Bold**, *it* and [docs](https://x.test/a)")).toBe(
      '<strong>Bold</strong>, <em>it</em> and <a href="https://x.test/a">docs</a>',
    );
  });
  test("a javascript: link is not made a link", () => {
    expect(inline("[x](javascript:alert(1))")).not.toContain("<a ");
  });
  test("an image, linked to itself, before the link pattern runs", () => {
    expect(inline("![Domain ownership](domain-ownership_groups.svg)")).toBe(
      '<a href="domain-ownership_groups.svg"><img src="domain-ownership_groups.svg" alt="Domain ownership" loading="lazy"></a>',
    );
    expect(inline("![a](https://x.test/a.png) and ![b](/img/b)")).toBe(
      '<a href="https://x.test/a.png"><img src="https://x.test/a.png" alt="a" loading="lazy"></a> and <a href="/img/b"><img src="/img/b" alt="b" loading="lazy"></a>',
    );
  });
  test("image alt text is escaped", () => {
    expect(inline('![<b>"x"</b>](x.png)')).toContain(
      'alt="&#60;b&#62;&#34;x&#34;&#60;/b&#62;"',
    );
  });
  test("javascript:, data: and non-image sources are not images", () => {
    for (const src of [
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "notes.txt",
      "//evil.test/x.png",
      "http://x.test/a.png",
    ])
      expect(inline(`![x](${src})`)).not.toContain("<img");
  });
  test("a relative image goes through the resolver, and a dropped one leaves its alt", () => {
    const opts = {
      image: (src: string) =>
        src === "a.svg" ? "/plans/p.assets/a.svg" : null,
    };
    expect(inline("![A](a.svg)", opts)).toContain(
      '<img src="/plans/p.assets/a.svg"',
    );
    expect(inline("![Gone](b.svg)", opts)).toBe("Gone");
    expect(renderMarkdown("> ![A](a.svg)", opts)).toContain(
      "/plans/p.assets/a.svg",
    );
  });
  test("snake_case words are not italic", () => {
    expect(inline("set ASK_HOOK_OFF now")).toBe("set ASK_HOOK_OFF now");
  });
});

describe("renderMarkdown", () => {
  test("headings, paragraphs and a rule", () => {
    expect(renderMarkdown("# One\n\nA line\nwrapped.\n\n---\n\n## Two")).toBe(
      "<h1>One</h1>\n<p>A line wrapped.</p>\n<hr>\n<h2>Two</h2>",
    );
  });
  test("a table with inline formatting", () => {
    const html = renderMarkdown(
      "| Option | Effect |\n| --- | --- |\n| **A** | Uses `x` |",
    );
    expect(html).toBe(
      "<table><thead><tr><th>Option</th><th>Effect</th></tr></thead><tbody><tr><td><strong>A</strong></td><td>Uses <code>x</code></td></tr></tbody></table>",
    );
  });
  test("a fenced block keeps its contents", () => {
    expect(renderMarkdown("```sh\necho '<a>'\n```")).toBe(
      "<pre><code class=\"language-sh\">echo '&#60;a&#62;'</code></pre>",
    );
  });
  test("lists with one nested level and a continued line", () => {
    expect(renderMarkdown("- One\n  - Sub\n- Two\n  continued")).toBe(
      "<ul><li>One<ul><li>Sub</li></ul></li><li>Two continued</li></ul>",
    );
    expect(renderMarkdown("1. First\n2. Second")).toBe(
      "<ol><li>First</li><li>Second</li></ol>",
    );
  });
  test("a quote", () => {
    expect(renderMarkdown("> Said **this**")).toBe(
      "<blockquote><p>Said <strong>this</strong></p></blockquote>",
    );
  });
  test("front matter is not shown", () => {
    expect(renderMarkdown("---\nstatus: x\n---\nText")).toBe("<p>Text</p>");
  });
});
