import { describe, expect, test } from "bun:test";

import type {
  PlannerSettings,
  SharedObsidianConfig,
} from "../src/config/types.ts";

import { Config } from "../src/config/config.ts";

const SHARED: SharedObsidianConfig = {
  clients: {
    "/Users/me/Repo/lekman": "Acme",
    "/Users/me/Repo/lekman/client-work": "Globex",
  },
  dashboard: "Dashboard.md",
  vault: "/Users/me/Vault",
};

const DEFAULTS: PlannerSettings = {
  atlasPage: "",
  atlasServer: "dashboard",
  atlasUrl: "",
  clients: [],
  dashboardPath: "",
  pollSeconds: 30,
  showClientHeadings: "auto",
  showCompleted: true,
  vaultRoot: "",
};

const SHARED_PATH = "/Users/me/.claude/obsidian.json";

describe("clientForPath", () => {
  test("takes the longest matching prefix", () => {
    expect(
      Config.clientForPath(
        SHARED.clients,
        "/Users/me/Repo/lekman/client-work/x",
      ),
    ).toBe("Globex");
  });

  test("matches the prefix itself", () => {
    expect(Config.clientForPath(SHARED.clients, "/Users/me/Repo/lekman")).toBe(
      "Acme",
    );
  });

  test("does not match a sibling with a shared name prefix", () => {
    expect(
      Config.clientForPath(SHARED.clients, "/Users/me/Repo/lekman-other"),
    ).toBeNull();
  });

  test("returns null with no map or no path", () => {
    expect(Config.clientForPath(undefined, "/x")).toBeNull();
    expect(Config.clientForPath(SHARED.clients, undefined)).toBeNull();
  });
});

describe("resolve", () => {
  test("derives dashboard and client from the shared config", () => {
    const config = Config.resolve(
      DEFAULTS,
      SHARED,
      "/Users/me/Repo/lekman/ai-toolkit",
      SHARED_PATH,
    );
    expect(config.dashboardPath).toBe("/Users/me/Vault/Dashboard.md");
    expect(config.clients).toEqual(["Acme"]);
    expect(config.problem).toBeNull();
  });

  test("settings override the shared config", () => {
    const config = Config.resolve(
      { ...DEFAULTS, clients: ["Globex"], dashboardPath: "/tmp/D.md" },
      SHARED,
      "/Users/me/Repo/lekman/ai-toolkit",
      SHARED_PATH,
    );
    expect(config.dashboardPath).toBe("/tmp/D.md");
    expect(config.clients).toEqual(["Globex"]);
  });

  test("shows every client when nothing resolves the workspace", () => {
    const config = Config.resolve(
      DEFAULTS,
      SHARED,
      "/somewhere/else",
      SHARED_PATH,
    );
    expect(config.clients).toEqual([]);
    expect(config.dashboardPath).toBe("/Users/me/Vault/Dashboard.md");
  });

  test("reports an unreadable shared config", () => {
    const config = Config.resolve(DEFAULTS, null, "/x", SHARED_PATH);
    expect(config.dashboardPath).toBeNull();
    expect(config.problem).toContain("Could not read");
  });

  test("reports a shared config with no vault", () => {
    const config = Config.resolve(DEFAULTS, {}, "/x", SHARED_PATH);
    expect(config.dashboardPath).toBeNull();
    expect(config.problem).toContain('no "vault"');
  });

  test("ignores blank entries in the client list", () => {
    const config = Config.resolve(
      { ...DEFAULTS, clients: ["  ", ""] },
      SHARED,
      "/Users/me/Repo/lekman",
      SHARED_PATH,
    );
    expect(config.clients).toEqual(["Acme"]);
  });
});

describe("resolve - view options", () => {
  test("carries the completed-task toggle through", () => {
    const config = Config.resolve(
      { ...DEFAULTS, showCompleted: false },
      SHARED,
      "/Users/me/Repo/lekman",
      SHARED_PATH,
    );
    expect(config.showCompleted).toBe(false);
  });

  test("clamps a negative poll interval to zero rather than looping fast", () => {
    const config = Config.resolve(
      { ...DEFAULTS, pollSeconds: -5 },
      SHARED,
      "/Users/me/Repo/lekman",
      SHARED_PATH,
    );
    expect(config.pollSeconds).toBe(0);
  });
});

describe("vaultRoot", () => {
  test("falls back to the shared vault when the setting is empty", () => {
    const config = Config.resolve(DEFAULTS, SHARED, undefined, SHARED_PATH);
    expect(config.vaultRoot).toBe("/Users/me/Vault");
  });

  test("the setting wins, so a hand-configured dashboard still links", () => {
    const config = Config.resolve(
      { ...DEFAULTS, vaultRoot: "/elsewhere/Vault" },
      SHARED,
      undefined,
      SHARED_PATH,
    );
    expect(config.vaultRoot).toBe("/elsewhere/Vault");
  });

  test("is null with neither, rather than an empty string", () => {
    // Null and "" would both be falsy, but the view spreads this onto the
    // model only when truthy; a null says "not known" without pretending a
    // root of "" exists.
    expect(
      Config.resolve(DEFAULTS, null, undefined, SHARED_PATH).vaultRoot,
    ).toBe(null);
  });
});

describe("the Atlas page", () => {
  test("defaults to the console page in the vault, with the sidebar page as fallback", () => {
    const config = Config.resolve(
      DEFAULTS,
      SHARED,
      "/Users/me/Repo/lekman",
      SHARED_PATH,
    );
    expect(config.atlasPagePath).toBe(
      "/Users/me/Vault/_Dashboard Sync/console.html",
    );
    expect(config.atlasFallbackPath).toBe(
      "/Users/me/Vault/_Dashboard Sync/sidebar.html",
    );
  });

  test("a set page has no fallback", () => {
    const config = Config.resolve(
      { ...DEFAULTS, atlasPage: "/tmp/page.html" },
      SHARED,
      "/Users/me/Repo/lekman",
      SHARED_PATH,
    );
    expect(config.atlasPagePath).toBe("/tmp/page.html");
    expect(config.atlasFallbackPath).toBeNull();
  });
});
