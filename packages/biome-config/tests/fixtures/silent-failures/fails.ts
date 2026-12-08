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

// The declared return type is unknown, so it does not name the empty value:
// a corrupt stored record reads as "no record".
export function parsesToUnknown(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch { // expect: plugin/catch-returns-fallback
    return undefined;
  }
}

// The type names undefined, but the try block reads storage instead of
// parsing, so a storage failure reads as "nothing stored".
export function readsStorage(storage: Storage): number | undefined {
  try {
    const raw = storage.getItem("level");
    return raw === null ? undefined : Number(raw);
  } catch { // expect: plugin/catch-returns-fallback
    return undefined;
  }
}

// An empty array is never a declared answer for a failure.
export function parsesToEmptyArray(text: string): number[] {
  try {
    return JSON.parse(text) as number[];
  } catch { // expect: plugin/catch-returns-fallback
    return [];
  }
}

// The type names undefined, and the catch returns null.
export function returnsOtherEmptyValue(text: string): number | undefined {
  try {
    return JSON.parse(text) as number;
  } catch { // expect: plugin/catch-returns-fallback
    return null;
  }
}

// The nearest function decides, and the inner arrow declares no type.
export function nestedWithoutType(text: string): number | undefined {
  const read = () => {
    try {
      return JSON.parse(text) as number;
    } catch { // expect: plugin/catch-returns-fallback
      return undefined;
    }
  };
  return read();
}

export function bodyOrNothing(response: Response): Promise<unknown> {
  return response.json().catch(() => undefined); // expect: plugin/promise-catch-fallback
}

export function loadsOrNothing(): Promise<number[] | undefined> {
  return load().catch(() => undefined); // expect: plugin/promise-catch-fallback
}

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
