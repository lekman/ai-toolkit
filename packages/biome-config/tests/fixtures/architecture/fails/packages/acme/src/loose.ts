// Every form of a loose exported function in a package's logic.
export function total(a: number, b: number) { return a + b; } // expect: plugin/logic-static-classes
export function totalTyped(a: number, b: number): number { return a + b; } // expect: plugin/logic-static-classes
export async function totalLater(a: number) { return await Promise.resolve(a); } // expect: plugin/logic-static-classes
export async function totalLaterTyped(a: number): Promise<number> { return await Promise.resolve(a); } // expect: plugin/logic-static-classes
export const add = (a: number) => a + 1; // expect: plugin/logic-static-classes
export const addTyped = (a: number): number => a + 1; // expect: plugin/logic-static-classes
export const addLater = async (a: number) => await Promise.resolve(a); // expect: plugin/logic-static-classes
export const addLaterTyped = async (a: number): Promise<number> => await Promise.resolve(a); // expect: plugin/logic-static-classes
export const double = a => a * 2; // expect: plugin/logic-static-classes
export const same = <T,>(value: T): T => value; // expect: plugin/logic-static-classes
export const half = function (a: number) { return a / 2; }; // expect: plugin/logic-static-classes
export default function round(a: number) { return Math.round(a); } // expect: plugin/logic-static-classes
