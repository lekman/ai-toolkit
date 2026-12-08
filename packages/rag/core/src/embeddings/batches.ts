/** The most a provider takes in one embedding request. */
export interface BatchLimits {
  /** The most texts in one request. */
  maxInputs: number;
  /**
   * The most tokens in one request. Texts are measured in UTF-8 bytes, which
   * is never less than their token count, so a batch within this number of
   * bytes is within the token limit without a tokenizer.
   */
  maxTokens: number;
}

/** Splits the texts of one embed call into requests a provider accepts. */
export class EmbeddingBatches {
  /**
   * Split texts into batches, in order, each within both limits. A single
   * text larger than the token limit gets a batch of its own, and the
   * provider decides what to do with it.
   */
  static split(texts: string[], limits: BatchLimits): string[][] {
    const batches: string[][] = [];
    let current: string[] = [];
    let size = 0;
    for (const text of texts) {
      const bytes = Buffer.byteLength(text, "utf8");
      if (
        current.length > 0 &&
        (current.length >= limits.maxInputs || size + bytes > limits.maxTokens)
      ) {
        batches.push(current);
        current = [];
        size = 0;
      }
      current.push(text);
      size += bytes;
    }
    if (current.length > 0) batches.push(current);
    return batches;
  }
}
