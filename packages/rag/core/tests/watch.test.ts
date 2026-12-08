import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ScanReport } from "../src/indexer";

import { WatchRunner } from "../src/indexer";
import { EmbeddingsMock } from "./mocks/embeddings.mock";
import { ReaderMock } from "./mocks/reader.mock";
import { StoreMock } from "./mocks/store.mock";

let root = "";
afterEach(() => rmSync(root, { force: true, recursive: true }));

describe("WatchRunner", () => {
  test("reports a scan that fails and stays up", async () => {
    root = mkdtempSync(join(tmpdir(), "rag-watch-"));
    /** A store that cannot be read, as when its folder is gone. */
    class Broken extends StoreMock {
      override async listPaths(): Promise<string[]> {
        throw new Error("store unavailable");
      }
    }
    const reports: ScanReport[] = [];
    const failed = new Promise<unknown>((resolve) => {
      const stop = new WatchRunner(
        (report) => reports.push(report),
        1,
        () => true,
        (error) => {
          stop();
          resolve(error);
        },
      ).run(root, new ReaderMock(), new Broken(), new EmbeddingsMock());
    });
    expect(String(await failed)).toContain("store unavailable");
    expect(reports).toEqual([]);
  });
});
