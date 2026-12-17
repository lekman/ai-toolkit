import { describe, expect, test } from "bun:test";

import { Atlas } from "../src/atlas/atlas.ts";
import { Frame } from "../src/atlas/frame.ts";

describe("Frame.url", () => {
  test("is the server's console, opened on the repository's client", () => {
    expect(Frame.url(" https://atlas.example/ ", null)).toBe(
      "https://atlas.example/console",
    );
    expect(Frame.url("https://atlas.example/other?x=1", "acme")).toBe(
      "https://atlas.example/console#client=acme",
    );
  });

  test("takes plain http on this machine only, and no other address", () => {
    expect(Frame.url("http://[::1]:7400", null)).toBe(
      "http://[::1]:7400/console",
    );
    expect(Frame.url("http://127.0.0.1:7400", null)).toBe(
      "http://127.0.0.1:7400/console",
    );
    for (const bad of ["", "atlas", "http://atlas.example", "file:///etc/x"]) {
      expect(Frame.url(bad, null)).toBeNull();
    }
  });
});

describe("Frame.page", () => {
  const html = Frame.page("https://atlas.example/console#client=acme", "N0nce");

  test("frames that server and lets nothing else load", () => {
    expect(html).toContain('src="https://atlas.example/console#client=acme"');
    expect(html).toContain(
      "default-src 'none'; frame-src https://atlas.example;",
    );
    expect(html).toContain("script-src 'nonce-N0nce'");
  });

  test("counts messages from the server's own origin only", () => {
    expect(html).toContain('origin !== "https://atlas.example"');
  });
});

describe("openLink", () => {
  const ask = (url: unknown) =>
    Atlas.request({ id: 1, kind: "openLink", type: "atlas", url });

  test("takes web addresses, and refuses commands and files", () => {
    expect(ask("https://tracker.example/HAL-1")).toEqual({
      id: 1,
      kind: "openLink",
      url: "https://tracker.example/HAL-1",
    });
    expect(ask("https:////tracker.example")).toMatchObject({
      url: "https://tracker.example/",
    });
    for (const bad of [
      "https://[",
      "command:x",
      "file:///etc/x",
      "https://a b",
      "",
      1,
    ]) {
      expect(ask(bad)).toBeNull();
    }
  });
});
