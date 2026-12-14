import { describe, expect, it } from "bun:test";

import { repoClients } from "./day/prs.ts";
import { type Database, recordToDos } from "./day/waiting-io.ts";
import {
  type ClientMaps,
  dayClientNames,
  itemClient,
  nameAt,
  reposIn,
  type Roster,
  sessionClient,
  ticketClients,
  ticketPrefixesIn,
} from "./todo-logic.ts";

const roster: Roster = {
  commander: "Commander",
  agents: [
    { name: "Acme", client: "Acme Corp", cwd: "/repo/acme" },
    { name: "Globex", client: "Globex", cwd: "/repo/globex" },
    { name: "Wonka Site", client: "Wonka", cwd: "/repo/wonka" },
  ],
};

const maps: ClientMaps = {
  clients: [
    { id: "acme", name: "Acme Corp" },
    { id: "globex", name: "Globex" },
    { id: "initech", name: "Initech" },
    { id: "wonka", name: "Wonka Industries" },
    { id: "home", name: "Example Consulting" },
  ],
  names: dayClientNames({ wonka: { name: "Wonka" } }),
  repos: repoClients(
    { accounts: [{ owners: [{ name: "globex-labs", client: "globex" }] }] },
    { "acme-labs": "acme", "example/initech-site": "initech" },
  ),
  roster,
  tickets: ticketClients(
    { "Acme Corp": { jira: { project: "ACM" } }, Globex: { jira: null } },
    { INI: "initech" },
  ),
};

describe("the client of a To do item", () => {
  it("takes the repository's client over the folder the session runs in", () => {
    const fallback = sessionClient(roster, "Acme", "/repo/acme", "home");
    expect(fallback).toBe("Acme Corp");
    expect(itemClient("Merge globex-labs/app#12", maps, fallback)).toBe(
      "globex",
    );
    expect(
      itemClient(
        "Approve https://github.com/globex-labs/app/pull/12",
        maps,
        fallback,
      ),
    ).toBe("globex");
  });

  it("finds one client per item: repository, repository owner, ticket key, name, agent", () => {
    const fallback = sessionClient(roster, "Acme", "/repo/acme", "home");
    expect(itemClient("Review example/initech-site#3", maps, fallback)).toBe(
      "initech",
    );
    expect(itemClient("Merge acme-labs/api#7", maps, null)).toBe("acme");
    expect(itemClient("Answer the question on ACM-41", maps, null)).toBe(
      "acme",
    );
    expect(itemClient("Close INI-9 once deployed", maps, fallback)).toBe(
      "initech",
    );
    expect(itemClient("Send the invoice to Initech", maps, fallback)).toBe(
      "initech",
    );
    expect(itemClient("Book the Wonka review", maps, fallback)).toBe("wonka");
    expect(
      itemClient("Tell Wonka Site to restart its build", maps, fallback),
    ).toBe("wonka");
  });

  it("takes the owner's name as the client when the owner maps to nothing", () => {
    expect(itemClient("Merge initech/site#2", maps, "Acme Corp")).toBe(
      "initech",
    );
  });

  it("takes the agent an item names when it names no client", () => {
    const agents: ClientMaps = {
      ...maps,
      roster: {
        agents: [{ name: "Ops Portal", client: "Globex" }],
      },
    };
    expect(
      itemClient("Ask Ops Portal for the release notes", agents, "acme"),
    ).toBe("globex");
  });

  it("falls back to the folder's client for a worker that names none", () => {
    const fallback = sessionClient(
      roster,
      "Helper",
      "/repo/globex/app",
      "home",
    );
    expect(fallback).toBe("Globex");
    expect(itemClient("Renew the certificate", maps, fallback)).toBe("globex");
  });

  it("gives the commander the default client, never its folder's", () => {
    const fallback = sessionClient(roster, "Commander", "/repo/acme", "home");
    expect(fallback).toBe("home");
    expect(itemClient("Renew the certificate", maps, fallback)).toBe("home");
    expect(itemClient("Merge globex-labs/app#12", maps, fallback)).toBe(
      "globex",
    );
    expect(sessionClient(roster, "Commander", "/repo/acme", null)).toBeNull();
  });

  it("gives no client when nothing names one and the session has none", () => {
    const fallback = sessionClient(roster, "Helper", "/elsewhere", "home");
    expect(fallback).toBeNull();
    expect(itemClient("Renew the certificate", maps, fallback)).toBeNull();
  });

  it("ignores a mapping to a client the task database does not have", () => {
    const stale: ClientMaps = { ...maps, tickets: { OLD: "gone" } };
    expect(itemClient("Close OLD-3", stale, "globex")).toBe("globex");
  });
});

describe("reading an item", () => {
  it("reads repositories, but not folders in a path", () => {
    expect(
      reposIn(
        "Merge acme-labs/api#7 and https://github.com/globex-labs/app/pull/2.",
      ),
    ).toEqual(["acme-labs/api", "globex-labs/app"]);
    expect(reposIn("Edit ~/Repo/acme/app/README.md")).toEqual([]);
  });

  it("reads ticket key prefixes outside addresses", () => {
    expect(
      ticketPrefixesIn("ACM-1 and INI-22, see https://x.example/FOO-3"),
    ).toEqual(["ACM", "INI"]);
  });

  it("matches a name as whole words, in any case, with spaces or hyphens", () => {
    expect(nameAt("ask acme corp", "Acme Corp")).toBe(4);
    expect(nameAt("the acme-corp page", "Acme Corp")).toBe(4);
    expect(nameAt("acmecorp", "Acme Corp")).toBe(-1);
    expect(nameAt("the globexes", "Globex")).toBe(-1);
  });
});

describe("recording a commander's To do list", () => {
  it("files each item under its own client, and checks each client's open asks", () => {
    const added: [string, string][] = [];
    const searched: (string | undefined)[] = [];
    const db: Database = {
      search: (clientId) => {
        searched.push(clientId);
        return { items: [], cut: false };
      },
      show: () => {
        throw new Error("not read");
      },
      add: (input) => {
        added.push([input.clientId, input.title]);
      },
      log: () => {},
    };
    const fallback = sessionClient(roster, "Commander", "/repo/acme", "home");
    const done = recordToDos(
      {
        reply: [
          "Done.",
          "",
          "**To do**",
          "1. Merge globex-labs/app#12.",
          "2. Answer the question on ACM-41.",
          "3. Send the invoice to Initech.",
          "4. Tell Wonka Site to restart its build.",
          "5. Renew the certificate.",
        ].join("\n"),
        session: "Commander",
        clientFor: (item) => itemClient(item, maps, fallback),
        operator: "Sam",
      },
      db,
    );
    expect(added.map(([clientId]) => clientId)).toEqual([
      "globex",
      "acme",
      "initech",
      "wonka",
      "home",
    ]);
    expect(done.every((d) => d.action === "added")).toBe(true);
    expect(searched).toEqual(["globex", "acme", "initech", "wonka", "home"]);
  });

  it("skips an item that has no client", () => {
    const db: Database = {
      search: () => ({ items: [], cut: false }),
      show: () => {
        throw new Error("not read");
      },
      add: () => {
        throw new Error("not added");
      },
      log: () => {},
    };
    expect(
      recordToDos(
        {
          reply: "**To do**\n1. Renew the certificate.",
          session: "Helper",
          clientFor: () => null,
          operator: "Sam",
        },
        db,
      ),
    ).toEqual([{ item: "Renew the certificate.", action: "no client" }]);
  });
});
