// Each line marked with `expect:` must report that rule, and nothing else may
// be reported. `expect-next-line:` marks the line below it, for code where a
// trailing comment would change the result. The code is wrong on purpose.
declare function load(): Promise<number[]>;
declare function parse(text: string): number;

export async function emptyCatch(): Promise<void> {
  try {
    await load();
    // expect-next-line: lint/suspicious/noEmptyBlockStatements
  } catch {}
}

export function returnsNull(): null | number {
  try {
    return parse("1");
  } catch { // expect: plugin/catch-returns-fallback
    return null;
  }
}

export function returnsEmptyArray(): number[] {
  try {
    return [parse("1")];
  } catch (error) { // expect: plugin/catch-returns-fallback
    return [];
  }
}

export function returnsNothing(): void {
  try {
    parse("1");
  } catch { // expect: plugin/catch-returns-fallback
    return;
  }
}

export const toEmptyArray = load().catch(() => []); // expect: plugin/promise-catch-fallback
export const toNull = load().catch(() => { return null; }); // expect: plugin/promise-catch-fallback
export const toEmptyObject = load().catch(() => ({})); // expect: plugin/promise-catch-fallback
export const toEmptyObjectInBlock = load().catch(() => { return {}; }); // expect: plugin/promise-catch-fallback
export const fromFunction = load().catch(function () { return {}; }); // expect: plugin/promise-catch-fallback

export function lostCause(): number {
  try {
    return parse("1");
  } catch (error) {
    throw new Error("parse failed"); // expect: lint/style/useErrorCause
  }
}

export function rethrowsOnly(): number {
  try {
    return parse("1");
  } catch (error) {
    throw error; // expect: lint/complexity/noUselessCatch
  }
}

export function reassigns(): number {
  try {
    return parse("1");
  } catch (error) {
    error = new Error("replaced"); // expect: lint/suspicious/noCatchAssign
    throw error;
  }
}

export function finallyReturns(): number {
  try {
    return parse("1");
  } finally {
    return 0; // expect: lint/correctness/noUnsafeFinally
  }
}

export function throwsString(): never {
  throw "failed"; // expect: lint/style/useThrowOnlyError
}

export function noMessage(): never {
  throw new Error(); // expect: lint/suspicious/useErrorMessage
}

export function notThrown(): void {
  new Error("never thrown"); // expect: lint/nursery/noMissingThrow
}

export function rejectsString(): Promise<void> {
  return new Promise((_, reject) => reject("failed")); // expect: lint/nursery/usePromiseRejectErrors
}

export function floating(): void {
  load(); // expect: lint/nursery/noFloatingPromises
}

export function misused(items: number[]): void {
  items.forEach(async () => { await load(); }); // expect: lint/nursery/noMisusedPromises
}
