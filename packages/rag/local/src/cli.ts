#!/usr/bin/env node
/**
 * `rag` — the local runtime CLI.
 *
 *   rag install [--vault <path>] [--storage <dir>] [--server]
 *                                                    set up + IQ (+ scan + OQ --rw when the key exists);
 *                                                    --server also installs the always-on tailnet MCP agent
 *   rag server [--port <n>] [--host <addr>]          run the tailnet MCP server in the foreground
 *   rag iq                                           installation qualification, report to <storage>/qualification/
 *   rag oq [--rw]                                    operational qualification (read-only, or end-to-end with cleanup)
 *   rag scan                                         one full reconcile of the vault into the store
 *   rag watch                                        watch the vault and reconcile on change
 *   rag mcp                                          stdio MCP server (used by Claude Code)
 */

import type { ScanReport } from "@lekman/rag-core";

import {
  Exclusions,
  findTailnetAddress,
  Indexer,
  LanceDbChunkStore,
  McpHttpServer,
  McpStdioServer,
  VaultReader,
  VoyageEmbeddings,
  WatchRunner,
} from "@lekman/rag-core";
import { fileURLToPath } from "node:url";

import { Config, ConfigStore, DEFAULT_STORAGE } from "./config";
import { Installer } from "./install";
import { Iq, Oq, QualificationRunner, Report } from "./qualification";

const arg = (name: string): string | undefined => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const has = (flag: string): boolean => process.argv.includes(flag);

const command = process.argv[2];
const storageDir = arg("storage") ?? DEFAULT_STORAGE;
ConfigStore.loadEnv(storageDir);

const requireConfig = () => {
  const config = ConfigStore.load(storageDir);
  if (!config || Config.validate(config).length > 0) {
    console.error("No valid config — run `rag install` first.");
    process.exit(2);
  }
  return config;
};

/**
 * Say out loud that a reconcile refused to delete.
 *
 * The report already carries `refusedRemoval`, but a field inside a JSON blob
 * is exactly the shape of miss this guard exists to prevent: the run looks
 * successful, and the index is quietly stale. stderr is the one channel the
 * launchd logs and an interactive run both surface.
 */
const warnOnRefusal = (report: ScanReport): void => {
  for (const failed of report.embedFailed) {
    console.error(
      `NOT embedded: ${failed.path}: ${failed.reason}\n` +
        "Its earlier chunks are kept, and the next scan tries it again.",
    );
  }
  const refusal = report.refusedRemoval;
  if (!refusal) return;
  const detail =
    refusal.reason === "vault-empty"
      ? "the vault yielded no files at all"
      : `it would have removed ${String(refusal.wouldRemove)} of ${String(refusal.indexedPaths)} indexed paths`;
  console.error(
    `REFUSED to reconcile: ${detail}.\n` +
      "Nothing was deleted — the index is intact but now stale.\n" +
      "Check that vaultPath still points at the vault, then scan again.",
  );
};

const requireEmbeddings = (): VoyageEmbeddings => {
  const key = process.env["VOYAGE_API_KEY"];
  if (!key) {
    console.error(
      `VOYAGE_API_KEY missing — add it to ${storageDir}/env (mode 600).`,
    );
    process.exit(3);
  }
  return new VoyageEmbeddings(key);
};

switch (command) {
  case "install": {
    const vault = arg("vault") ?? Installer.detectVault();
    if (!vault) {
      console.error("Could not detect a vault — pass --vault <path>.");
      process.exit(2);
    }
    const config = await Installer.prepareStorage(vault, storageDir);
    console.log(`storage ready: ${config.storageDir}`);

    const cliPath = fileURLToPath(import.meta.url);
    const withServer = process.argv.includes("--server");
    for (const path of await Installer.installAgents(
      cliPath,
      storageDir,
      withServer,
    )) {
      console.log(`launchd agent installed: ${path}`);
    }
    console.log(
      (await Installer.registerMcp(cliPath))
        ? "MCP server registered with Claude Code (user scope)"
        : "MCP registration failed — is the `claude` CLI on PATH?",
    );

    const probes = await QualificationRunner.gatherIqProbes(config, storageDir);
    const iqResults = Iq.evaluate(probes);
    const iqReport = await QualificationRunner.writeReport(
      storageDir,
      "IQ",
      iqResults,
    );
    console.log(
      `IQ ${Report.allPass(iqResults) ? "PASS" : "FAIL"} — ${iqReport}`,
    );

    if (probes.voyageKeyPresent && probes.voyageStatus === 200) {
      const embeddings = requireEmbeddings();
      const reader = new VaultReader(config.vaultPath);
      const store = new LanceDbChunkStore(config.dataDir);
      console.log("first scan starting…");
      const scan = await Indexer.scan(reader, store, embeddings);
      console.log(
        `scan done: ${scan.scannedFiles} files, ${scan.chunkCount} chunks, ${scan.embedded} embedded, ${scan.upsertedFiles} written`,
      );
      const oqResults = [
        ...(await Oq.readOnlyChecks(
          store,
          embeddings,
          "architecture decisions",
          config.freshnessDays,
          Date.now(),
          await QualificationRunner.measureStorageBytes(config.dataDir),
        )),
        ...(await QualificationRunner.readWriteChecks(
          config,
          reader,
          store,
          embeddings,
        )),
      ];
      const oqReport = await QualificationRunner.writeReport(
        storageDir,
        "OQ",
        oqResults,
      );
      console.log(
        `OQ ${Report.allPass(oqResults) ? "PASS" : "FAIL"} — ${oqReport}`,
      );
    } else {
      console.log(
        `Skipping first scan and OQ: add VOYAGE_API_KEY to ${storageDir}/env, then run \`rag iq && rag scan && rag oq --rw\`.`,
      );
    }
    break;
  }

  case "iq": {
    const config = ConfigStore.load(storageDir);
    const results = Iq.evaluate(
      await QualificationRunner.gatherIqProbes(config, storageDir),
    );
    const report = await QualificationRunner.writeReport(
      storageDir,
      "IQ",
      results,
    );
    console.log(`IQ ${Report.allPass(results) ? "PASS" : "FAIL"} — ${report}`);
    process.exit(Report.allPass(results) ? 0 : 1);
    break;
  }

  case "oq": {
    const config = requireConfig();
    const embeddings = requireEmbeddings();
    const store = new LanceDbChunkStore(config.dataDir);
    const results = await Oq.readOnlyChecks(
      store,
      embeddings,
      "architecture decisions",
      config.freshnessDays,
      Date.now(),
      await QualificationRunner.measureStorageBytes(config.dataDir),
    );
    if (has("--rw")) {
      const reader = new VaultReader(config.vaultPath);
      results.push(
        ...(await QualificationRunner.readWriteChecks(
          config,
          reader,
          store,
          embeddings,
        )),
      );
    }
    const report = await QualificationRunner.writeReport(
      storageDir,
      "OQ",
      results,
    );
    console.log(`OQ ${Report.allPass(results) ? "PASS" : "FAIL"} — ${report}`);
    process.exit(Report.allPass(results) ? 0 : 1);
    break;
  }

  // Compaction already runs at the end of every scan, so this is not where
  // the store is kept small — the scan does that. It exists because nothing
  // was *checking*. The store reached 29 GB on 15 Aug and the only reason
  // anyone noticed was an unrelated investigation; a guard that no schedule
  // runs is a guard that reports a problem after it has cost something.
  //
  // Compacting again here is cheap insurance for the case the scans have
  // stopped: a dead watcher means no compaction either, and the checks below
  // would then be reading a store nobody has maintained.
  case "maintain": {
    const config = requireConfig();
    const embeddings = requireEmbeddings();
    const store = new LanceDbChunkStore(config.dataDir);

    const before = await QualificationRunner.measureStorageBytes(
      config.dataDir,
    );
    await store.optimize(Indexer.versionCutoff(new Date()));
    const after = await QualificationRunner.measureStorageBytes(config.dataDir);

    const results = await Oq.readOnlyChecks(
      store,
      embeddings,
      "architecture decisions",
      config.freshnessDays,
      Date.now(),
      after,
    );
    results.unshift({
      detail: `${(before / 1_048_576).toFixed(0)} MiB before, ${(after / 1_048_576).toFixed(0)} MiB after`,
      name: "compaction ran",
      pass: true,
      remediation: "",
    });

    const report = await QualificationRunner.writeReport(
      storageDir,
      "MAINT",
      results,
    );
    const ok = Report.allPass(results);
    console.log(
      `maintain ${ok ? "PASS" : "FAIL"} — ${(after / 1_048_576).toFixed(0)} MiB, ${await store.count()} chunks — ${report}`,
    );
    // Non-zero on failure so launchd records it and `rag maintain` is usable
    // as a check in any pipeline, not only as a cron body.
    process.exit(ok ? 0 : 1);
    break;
  }

  case "scan": {
    const config = requireConfig();
    const report = await Indexer.scan(
      new VaultReader(config.vaultPath),
      new LanceDbChunkStore(config.dataDir),
      requireEmbeddings(),
    );
    console.log(JSON.stringify(report, null, 2));
    warnOnRefusal(report);
    break;
  }

  case "watch": {
    const config = requireConfig();
    const stop = new WatchRunner(
      (report) => {
        console.log(`[${new Date().toISOString()}] ${JSON.stringify(report)}`);
        warnOnRefusal(report);
      },
      3000,
      Exclusions.shouldTriggerScan,
    ).run(
      config.vaultPath,
      new VaultReader(config.vaultPath),
      new LanceDbChunkStore(config.dataDir),
      requireEmbeddings(),
    );
    process.on("SIGINT", () => {
      stop();
      process.exit(0);
    });
    process.on("SIGTERM", () => {
      stop();
      process.exit(0);
    });
    console.log(`watching ${config.vaultPath}`);
    break;
  }

  case "mcp": {
    const config = requireConfig();
    await McpStdioServer.serve(
      new LanceDbChunkStore(config.dataDir),
      requireEmbeddings(),
    );
    break;
  }

  case "server": {
    // The always-on tailnet server. Bind discovery is fatal when it fails:
    // falling back to another interface would put the whole vault index on the
    // LAN, so an unreachable server is the correct outcome, not a degraded one.
    const config = requireConfig();
    const host = arg("host") ?? findTailnetAddress();
    if (!host) {
      console.error(
        "no Tailscale address on this machine — refusing to start.\n" +
          "This server binds to the tailnet only. Bring Tailscale up first.",
      );
      process.exit(4);
    }
    const port = Number(arg("port") ?? 7777);
    const running = await McpHttpServer.serve(
      new LanceDbChunkStore(config.dataDir),
      requireEmbeddings(),
      { host, port },
    );
    console.log(
      `rag server listening on http://${running.address.host}:${String(running.address.port)} (tailnet only)`,
    );
    break;
  }

  default:
    console.error(
      "usage: rag <install|iq|oq [--rw]|maintain|scan|watch|mcp|server> [--vault <path>] [--storage <dir>]",
    );
    process.exit(2);
}
