// The same jobs as fails.ts, written so the error stays visible. Nothing here
// may be reported.
declare function load(): Promise<number[]>;
declare function parse(text: string): number;
declare const log: { error(message: string, error: unknown): void };
declare function send(): Promise<{ ok: boolean }>;

export function rethrowsWithCause(): number {
  try {
    return parse("1");
  } catch (error) {
    throw new Error("parse failed", { cause: error });
  }
}

export function logsThenFallsBack(): null | number {
  try {
    return parse("1");
  } catch (error) {
    log.error("parse failed, using no value", error);
    return null;
  }
}

export function fallbackWithValue(): number {
  try {
    return parse("1");
  } catch {
    return 1;
  }
}

export const logged = load().catch((error: unknown) => {
  log.error("load failed", error);
  return [];
});

export const withValue = load().catch(() => ({ items: [] }));

export const wrapped = load().catch((error: unknown) => {
  throw new Error("load failed", { cause: error });
});

export async function awaited(): Promise<void> {
  await load();
}

export function ignoredOnPurpose(): void {
  void load();
}

export function rejectsError(): Promise<void> {
  return new Promise((_, reject) => reject(new Error("failed")));
}

export function emptyWithReason(): void {
  try {
    parse("1");
  } catch {
    // The value is optional; a parse failure leaves the default in place.
  }
}

// Parse untrusted input, or return nothing. The declared return type names
// the empty value, and the try block parses, so the empty value is the
// declared answer for input that is not in the format.
export function parsesOrUndefined(
  text: string,
): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function parsesOrNull(text: string): { checks: string[] } | null {
  let raw: { checks?: string[] };
  try {
    raw = JSON.parse(text) as { checks?: string[] };
  } catch {
    return null;
  }
  return { checks: raw.checks ?? [] };
}

export function decodesOrUndefined(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

export async function importsOrUndefined(
  jwk: JsonWebKey,
): Promise<CryptoKey | undefined> {
  try {
    return await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
  } catch {
    return undefined;
  }
}

export async function importsPublicOrUndefined(
  spki: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey | undefined> {
  const key = await crypto.subtle
    .importKey("spki", spki, { name: "RSA-OAEP", hash: "SHA-256" }, false, [
      "encrypt",
    ])
    .catch(() => undefined);
  return key;
}

// A function declared to return boolean says whether the work succeeded, so
// false is the declared answer for a failure.
export async function accepted(): Promise<boolean> {
  try {
    const sent = await send();
    return sent.ok;
  } catch {
    return false;
  }
}

// A getter's own return type counts as its contract.
export const settings = {
  text: "{}",
  get parsed(): Record<string, unknown> | undefined {
    try {
      return JSON.parse(this.text) as Record<string, unknown>;
    } catch {
      return undefined;
    }
  },
};
