import { describe, expect, test } from "bun:test";

import { EmbeddingBatches, VoyageEmbeddings } from "../src/embeddings";
import { VOYAGE_LIMITS } from "../src/embeddings/voyage.system";

describe("EmbeddingBatches.split", () => {
  const limits = { maxInputs: 3, maxTokens: 10 };

  test("keeps every text, in order, within both limits", () => {
    const texts = ["aa", "bb", "cc", "dd", "eeeeeeee", "ff", "g"];
    const batches = EmbeddingBatches.split(texts, limits);
    expect(batches.flat()).toEqual(texts);
    expect(batches).toEqual([
      ["aa", "bb", "cc"],
      ["dd", "eeeeeeee"],
      ["ff", "g"],
    ]);
  });

  test("measures a text in bytes, not characters", () => {
    // Four characters of three bytes each do not fit beside two bytes.
    expect(EmbeddingBatches.split(["ab", "日本語字"], limits)).toEqual([
      ["ab"],
      ["日本語字"],
    ]);
  });

  test("gives a text over the token limit a batch of its own", () => {
    const big = "x".repeat(25);
    expect(EmbeddingBatches.split(["a", big, "b"], limits)).toEqual([
      ["a"],
      [big],
      ["b"],
    ]);
  });

  test("gives no batch for no texts", () => {
    expect(EmbeddingBatches.split([], limits)).toEqual([]);
  });
});

describe("VoyageEmbeddings.embed", () => {
  /** A Voyage that answers each text with its own number, and records requests. */
  const voyage = (fail?: (inputs: string[]) => boolean) => {
    const requests: string[][] = [];
    const send = (async (_url: unknown, init?: { body?: unknown }) => {
      const { input } = JSON.parse(String(init?.body)) as { input: string[] };
      requests.push(input);
      if (input.length > VOYAGE_LIMITS.maxInputs || fail?.(input)) {
        return new Response('{"detail":"The batch size limit is 1000."}', {
          status: 400,
        });
      }
      // Out of order on purpose: the client must sort by index.
      const data = input
        .map((text, index) => ({ embedding: [Number(text)], index }))
        .reverse();
      return Response.json({ data });
    }) as unknown as typeof fetch;
    return {
      client: new VoyageEmbeddings("key", "voyage-3.5", send),
      requests,
    };
  };

  test("sends 1,889 texts, the number that stopped the watcher, in two requests", async () => {
    const texts = Array.from({ length: 1889 }, (_, i) => String(i));
    const { client, requests } = voyage();
    const vectors = await client.embed(texts);
    expect(requests.map((r) => r.length)).toEqual([1000, 889]);
    expect(vectors.map(([n]) => n)).toEqual(texts.map(Number));
  });

  test("splits long texts by size as well as by count", async () => {
    const texts = Array.from({ length: 5 }, (_, i) =>
      String(i).padEnd(100_000, "0"),
    );
    const { client, requests } = voyage();
    expect(await client.embed(texts)).toHaveLength(5);
    expect(requests.map((r) => r.length)).toEqual([3, 2]);
  });

  test("sends nothing for no texts", async () => {
    const { client, requests } = voyage();
    expect(await client.embed([])).toEqual([]);
    expect(requests).toEqual([]);
  });

  test("fails with Voyage's answer when one request is refused", async () => {
    const { client } = voyage((input) => input.includes("7"));
    expect(client.embed(["1", "7"])).rejects.toThrow("Voyage API 400");
  });
});
