// The same jobs as fails.ts, written so the error stays visible. Nothing here
// may be reported.
declare function load(): Promise<number[]>;
declare function parse(text: string): number;
declare const log: { error(message: string, error: unknown): void };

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
