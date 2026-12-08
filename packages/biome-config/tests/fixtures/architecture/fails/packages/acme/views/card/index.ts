// A barrel in a folder below views/ counts too.
export { Loader } from "./Loader";
new Registry(); // expect: plugin/barrel-only-reexports
