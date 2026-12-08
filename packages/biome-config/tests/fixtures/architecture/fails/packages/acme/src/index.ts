export { Clock } from "./clock";
const rate = 1; // expect: plugin/barrel-only-reexports
let count = 0; // expect: plugin/barrel-only-reexports
function helper() { return rate + count; } // expect: plugin/barrel-only-reexports
class Helper { value = 1; } // expect: plugin/barrel-only-reexports
export default Helper; // expect: plugin/barrel-only-reexports
helper(); // expect: plugin/barrel-only-reexports
export enum State { Ready } // expect: plugin/barrel-only-reexports
export namespace Rates { // expect: plugin/barrel-only-reexports
  export const base = 1; // expect: plugin/barrel-only-reexports
}
