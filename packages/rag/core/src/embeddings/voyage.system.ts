import type { BatchLimits } from "./batches";
import type { IEmbeddingsProvider } from "./interfaces";

import { EmbeddingBatches } from "./batches";

const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";

/**
 * What one request to voyage-3.5 may hold. Voyage's embeddings reference
 * gives a list of at most 1,000 texts and at most 320K tokens in total, and
 * the API answered a list of 1,889 with "The batch size limit is 1000".
 * The token number here is lower than 320K to leave room for the request's
 * own overhead.
 */
export const VOYAGE_LIMITS: BatchLimits = {
  maxInputs: 1000,
  maxTokens: 300_000,
};

/** Voyage AI embeddings over HTTPS. Thin wrapper — no business logic. */
export class VoyageEmbeddings implements IEmbeddingsProvider {
  /** voyage-3.5 output dimensionality. */
  readonly dimensions = 1024;

  private readonly apiKey: string;
  private readonly model: string;
  private readonly send: typeof fetch;

  constructor(
    apiKey: string,
    model = "voyage-3.5",
    send: typeof fetch = fetch,
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.send = send;
  }

  /**
   * Embed documents, in as many requests as Voyage's limits need, one after
   * the other. One vector per text, in the order given.
   */
  async embed(texts: string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (const batch of EmbeddingBatches.split(texts, VOYAGE_LIMITS)) {
      vectors.push(...(await this.request(batch, "document")));
    }
    return vectors;
  }

  /** Embed a search query. */
  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.request([text], "query");
    if (!vector) throw new Error("Voyage returned no embedding for query");
    return vector;
  }

  private async request(
    input: string[],
    inputType: "document" | "query",
  ): Promise<number[][]> {
    const response = await this.send(VOYAGE_URL, {
      body: JSON.stringify({ input, input_type: inputType, model: this.model }),
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      method: "POST",
    });
    if (!response.ok) {
      throw new Error(
        `Voyage API ${response.status}: ${await response.text()}`,
      );
    }
    const payload = (await response.json()) as {
      data: { embedding: number[]; index: number }[];
    };
    if (payload.data.length !== input.length) {
      throw new Error(
        `Voyage returned ${payload.data.length} embeddings for ${input.length} texts`,
      );
    }
    return payload.data
      .sort((a, b) => a.index - b.index)
      .map((item) => item.embedding);
  }
}
