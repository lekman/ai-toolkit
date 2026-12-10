# @lekman/biome-config

Biome rules for two kinds of mistake that are cheap to write and expensive to
find. The first hides an error: the code runs, returns an empty value, and the
failure shows up later somewhere else. The second puts code in the wrong
place: a rule that reads the clock, a package that makes its own requests, a
barrel with logic in it. Both pass review often, because each one looks
harmless on its own line. These rules stop them at lint time, on every change.

[Mechanical Checks](../../practices/engineering/mechanical-checks.md) explains
why a lint rule is preferred to a review rule.

## Use

Requires Biome 2.6.9 or a later 2.6 release. Biome 2.6 added the package
manifest that this package uses.

```sh
npm install --save-dev --save-exact @lekman/biome-config
```

```json
{
  "extends": ["@lekman/biome-config/configs/all"]
}
```

Pick the config that fits the repository.

| Config            | Loads                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `silent-failures` | The rules that fail on code which hides an error. They apply to every file.                                |
| `architecture`    | The rules that fail on code in the wrong place. Each applies to the files the [Rules](#rules) table names. |
| `all`             | Both                                                                                                       |

Your own `biome.json` is read after the config, so a built-in rule you set
there wins. Biome has no setting that turns off one GritQL rule, so to leave
one out, do not extend the config that loads it. Name the rules you want
instead, as [Another Folder Layout](#another-folder-layout) shows.

Test files often use an empty function as a stub. To allow that, turn one rule
off for them:

```json
{
  "overrides": [
    {
      "includes": ["**/*.test.ts", "**/*.spec.ts"],
      "linter": {
        "rules": { "suspicious": { "noEmptyBlockStatements": "off" } }
      }
    }
  ]
}
```

To accept one finding, put a reason in a suppression comment on the line
above it:

```ts
// biome-ignore lint/plugin/@lekman/biome-config/catch-returns-fallback: the setting is optional
```

For a built-in rule, use its own name, such as
`lint/suspicious/noEmptyBlockStatements`. An empty block that holds a comment
saying why it is empty also passes.

### Another Folder Layout

The `architecture` config is written for a monorepo where each package keeps
its logic in `packages/<name>/src/` and its React views in
`packages/<name>/views/`, beside `apps/` and `services/` that run the
packages. Apps, services and scripts may make requests and read the clock, so
the package rules leave them alone.

For another layout, name each rule with your own paths. A repository with one
`src/` folder at its root can take the clock rule like this:

```json
{
  "plugins": [
    {
      "path": "@lekman/biome-config/logic-takes-now",
      "includes": ["src/**/*.ts", "!**/*.test.ts"]
    }
  ]
}
```

Every GritQL rule in the [Rules](#rules) table can be named the same way,
`@lekman/biome-config/<rule>`. The `silent-failures` preset loads its two
rules together.

### A Shared Config That Extends This One

Biome looks for a plugin package from the repository root, not from the
package that extends it. So a shared config package that extends
`@lekman/biome-config` must list it in `peerDependencies`, not only in
`dependencies`, and every repository that uses the shared config must install
`@lekman/biome-config` directly as well:

```sh
npm install --save-dev --save-exact @your-scope/biome-config @lekman/biome-config
```

Without the direct install, a package manager that isolates dependencies, such
as Bun with isolated installs, keeps `@lekman/biome-config` out of the root
`node_modules`, and Biome stops with "couldn't find the plugin package
@lekman/biome-config".

## Rules

`packages/*` stands for any package folder. A rule that names `src/` or
`views/` covers every folder below it. "Not specs or tests" leaves out
`*.spec.*` and `*.test.*` files.

| Rule                                                         | Config            | Fails on                                                                | Files                                                               | Why                                                      |
| ------------------------------------------------------------ | ----------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------- |
| [`catch-returns-fallback`](#catch-returns-fallback)          | `silent-failures` | An undeclared `catch { return null; }`, `[]`, `{}`, `false`, `""`, `0`  | All                                                                 | A failure looks like an empty result                     |
| [`promise-catch-fallback`](#promise-catch-fallback)          | `silent-failures` | An undeclared `.catch(() => [])`, `null`, `{}`, `false`, `""`, `0`      | All                                                                 | A rejected promise resolves, and the reason is lost      |
| [`noEmptyBlockStatements`][noEmptyBlockStatements]           | `silent-failures` | `catch {}` and any other empty block                                    | All                                                                 | The error is dropped with no trace                       |
| [`useErrorCause`][useErrorCause]                             | `silent-failures` | `throw new Error(msg)` inside a catch, without the error                | All                                                                 | The original stack trace is lost                         |
| [`noUselessCatch`][noUselessCatch]                           | `silent-failures` | A catch that only rethrows                                              | All                                                                 | It adds a block that does nothing                        |
| [`noCatchAssign`][noCatchAssign]                             | `silent-failures` | Assigning to the caught error                                           | All                                                                 | The error is replaced before anyone reads it             |
| [`noUnsafeFinally`][noUnsafeFinally]                         | `silent-failures` | `return` or `throw` in `finally`                                        | All                                                                 | It replaces the error that is on its way out             |
| [`useThrowOnlyError`][useThrowOnlyError]                     | `silent-failures` | `throw "failed"`                                                        | All                                                                 | A string has no stack trace                              |
| [`useErrorMessage`][useErrorMessage]                         | `silent-failures` | `new Error()` with no message                                           | All                                                                 | The log says that something failed, not what             |
| [`noMissingThrow`][noMissingThrow] (nursery)                 | `silent-failures` | `new Error(msg)` that is never thrown                                   | All                                                                 | The error was meant to stop the code, and does not       |
| [`usePromiseRejectErrors`][usePromiseRejectErrors] (nursery) | `silent-failures` | `reject("failed")`                                                      | All                                                                 | A string has no stack trace                              |
| [`noFloatingPromises`][noFloatingPromises] (nursery)         | `silent-failures` | A promise that is neither awaited, returned nor handled                 | All                                                                 | Its rejection reaches no one                             |
| [`noMisusedPromises`][noMisusedPromises] (nursery)           | `silent-failures` | An async callback where nothing waits for it, as in `forEach`           | All                                                                 | The loop ends before the work, and failures reach no one |
| [`no-requests`](#no-requests)                                | `architecture`    | `fetch`, `XMLHttpRequest`, `axios`                                      | `packages/*/src/`, `packages/*/views/`, not specs, tests or stories | A package that fetches can only run where the network is |
| [`logic-takes-now`](#logic-takes-now)                        | `architecture`    | `Date.now()`, `new Date()`, `performance.now()`                         | `.ts` in `packages/*/src/`, not specs or tests                      | A test cannot choose the time                            |
| [`logic-static-classes`](#logic-static-classes)              | `architecture`    | An exported function, in any form                                       | `.ts` in `packages/*/src/`, not specs or tests                      | Rules that belong together end up in separate files      |
| [`barrel-only-reexports`](#barrel-only-reexports)            | `architecture`    | A declaration that makes code, a default export or a call in `index.ts` | `index.ts` in `packages/*/src/` and `packages/*/views/`             | A reader looks for a rule in the file named for it       |
| [`types-hold-types`](#types-hold-types)                      | `architecture`    | A class or a function in `types.ts`                                     | `types.ts` in `packages/*/src/` and `packages/*/views/`             | Logic there has no spec of its own                       |
| [`props-readonly`](#props-readonly)                          | `architecture`    | A `...Props` type not wrapped in `Readonly<...>`                        | `.tsx` in `packages/*/views/`                                       | A view that changes its props changes its parent's data  |
| [`function-length`](#function-length)                        | `architecture`    | A function body over 80 lines (error)                                   | All, not specs or tests                                             | A long function mixes the outline with the detail        |
| [`function-length-warning`](#function-length-warning)        | `architecture`    | A function body of 51 to 80 lines (warning)                             | All, not specs or tests                                             | It shows a function growing before it fails the build    |

Four of the rules are in Biome's nursery group. Biome can rename or move a
nursery rule in a minor release, and a rule name it does not know stops it
with a configuration error. So the peer range accepts only the Biome minor
version the tests run against, now 2.6. To support a new minor version, raise
the version in `devDependencies` and the peer range together, and run the
tests.

### `catch-returns-fallback`

**Fix.** Rethrow the error with its cause, or log it before the fallback.

```ts
// Fails
try {
  return parse(text);
} catch {
  return null;
}

// Passes
try {
  return parse(text);
} catch (error) {
  throw new Error("parse failed", { cause: error });
}

// Passes, when an empty value is the right answer and someone should know
try {
  return parse(text);
} catch (error) {
  log.error("parse failed, using no value", error);
  return null;
}
```

**Why.** A catch block whose only statement returns `null`, `undefined`, `[]`,
`{}`, `false`, `""` or `0` makes a failure look like an empty result. The
caller shows an empty list, and nobody learns that the request failed. The
rule only fires when the return is the whole block, so any logging or other
handling passes. A fallback with a real value, such as a default setting, also
passes.

**Declared contracts pass.** Two shapes pass. In each, the empty value is the
answer the function declares for a failure, so the caller has to handle it.

- **Parse, or return nothing.** The function's declared return type names
  `undefined` or `null`, the catch returns that same value, and the try block
  calls `JSON.parse`, `new TextDecoder(...).decode` or `importKey`. These
  platform parsers report input in the wrong format only by throwing. So for
  untrusted input, "not in the format" is the whole answer, and the empty
  value carries it.
- **Whether it worked.** The function's declared return type is `boolean`,
  and the catch returns `false`.

`Promise<...>` around the type counts, but `false` passes only for exactly
`boolean`, not for a union such as `string | boolean`. The nearest enclosing
function decides, so a catch in an arrow function without a return type still
fails inside a method that has one. Getters, setters and constructors are
functions here too, and a getter's own return type counts. A parser call
counts only where the try block makes it, not inside a function the try block
defines.

```ts
// Passes: the type names undefined, and the try block parses
function claims(text: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

// Fails: unknown does not name undefined, so the failure is not declared
function stored(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Fails: the try block reads storage, so a storage failure reads as "none"
function level(storage: Storage): number | undefined {
  try {
    const raw = storage.getItem("level");
    return raw === null ? undefined : Number(raw);
  } catch {
    return undefined;
  }
}
```

An empty array, object, string or `0` never passes this way. A declared type
of `T[]` describes a list, not a failure.

### `promise-catch-fallback`

**Fix.** Log or report the error in the handler, or remove the handler and let
the rejection reach a caller that handles it.

```ts
// Fails
const items = await load().catch(() => []);

// Passes
const items = await load().catch((error: unknown) => {
  log.error("load failed", error);
  return [];
});
```

**Why.** This is the promise form of `catch-returns-fallback`. A `.catch`
handler that only returns an empty value turns a rejected promise into a
resolved one, and the reason is lost. An empty handler, `.catch(() => {})`,
already fails `noEmptyBlockStatements`.

The same [declared contracts](#catch-returns-fallback) pass. The handler may
return `undefined` or `null` when the enclosing function's declared return type
names that value and the promise the handler is chained to parses, as in
`crypto.subtle.importKey(...).catch(() => undefined)`. It may return `false`
when the declared return type is `boolean`.

### `no-requests`

**Fix.** Take the data as an argument. When the package must decide when to
load, take a function that loads it, and name the function for its job, such
as `load`. The app or service that runs the package makes the request.

```ts
// Fails: packages/acme/src/invoices.ts
export class Invoices {
  static async overdue(now: Date): Promise<Invoice[]> {
    const response = await fetch("/invoices");
    return Invoices.due(await response.json(), now);
  }
}

// Passes
export class Invoices {
  static async overdue(
    now: Date,
    load: () => Promise<Invoice[]>,
  ): Promise<Invoice[]> {
    return Invoices.due(await load(), now);
  }
}
```

**Why.** A package holds what the product does. When it makes its own
requests, it can only run where that network and those credentials are: not
in a test, not in a worker, not in a second app. A package that takes its data
as an argument runs anywhere and is tested with plain values. Specs, tests and
stories may load data. Type arguments, as in `axios.get<Invoice>(url)`, do
not hide a call. A function named `fetch` that is passed in still fails,
because the rule cannot tell it from the global one, so name it for its job.

### `logic-takes-now`

**Fix.** Take the time as an argument, named `now`.

```ts
// Fails: packages/acme/src/invoices.ts
static overdue(invoice: Invoice): boolean {
  return invoice.due.getTime() < Date.now();
}

// Passes
static overdue(invoice: Invoice, now: Date): boolean {
  return invoice.due.getTime() < now.getTime();
}
```

**Why.** Logic that reads the clock gives a different answer each time it
runs, so a test can check it only at the moment it runs. A test for "overdue
on the first of the month" then passes on most days and fails on one. With
`now` as an argument, a test picks any moment, and the caller decides which
clock to read. `performance.now()` fails too, because a duration measured
inside the logic is the same problem.

### `logic-static-classes`

**Fix.** Group the functions as static methods on a class named for what they
do. Logic that holds state is a class with instances.

```ts
// Fails: packages/acme/src/invoices.ts
export function total(invoice: Invoice): number { ... }
export const overdue = (invoice: Invoice, now: Date) => ...;

// Passes
export class Invoices {
  static total(invoice: Invoice): number { ... }
  static overdue(invoice: Invoice, now: Date): boolean { ... }
}
```

**Why.** A loose exported function has no home, so the next rule that belongs
with it often lands in another file. A class named for what it does groups
the rules that belong together, and a caller reads `Invoices.total` and knows
where to look. Every form of an exported function fails: a declaration, an
`async` one, a default export of a function or an arrow, and a `const` that
holds an arrow function or a function expression. Type arguments, a bare
parameter such as `x => x` and a return type do not hide one.

Biome's recommended rule
[`noStaticOnlyClass`](https://biomejs.dev/linter/rules/no-static-only-class)
warns on a class with only static members, which is the shape this rule asks
for. So the `architecture` config turns it off for the same files.

### `barrel-only-reexports`

**Fix.** Move the code into a file named for what it does, and re-export it
from the barrel.

```ts
// Fails: packages/acme/src/index.ts
export { Invoices } from "./invoices";
export const DEFAULT_CURRENCY = "EUR";

// Passes
export { Invoices } from "./invoices";
export { DEFAULT_CURRENCY } from "./currency";
```

**Why.** A barrel lists what a folder exposes. A reader looks for a rule in
the file named for it, and does not think to look in `index.ts`. Code in a
barrel also runs whenever anything imports the folder. An enum and a
namespace make code too, so they fail. A type passes.

### `types-hold-types`

**Fix.** Move the class or function into a file of its own, with a spec.
Types, and constants with a type, stay.

```ts
// Fails: packages/acme/src/types.ts
export type Invoice = Readonly<{ id: string; total: number }>;
export const isPaid = (invoice: Invoice) => invoice.total === 0;

// Passes
export type Invoice = Readonly<{ id: string; total: number }>;
export type Check = (invoice: Invoice) => boolean;
export const CURRENCIES = ["EUR", "SEK"] as const;
```

**Why.** A function in `types.ts` is logic hidden in a file nobody tests,
because a reader expects only types there. In its own file it has a spec
beside it. A function type, such as `Check` above, is a type and passes.

### `props-readonly`

**Fix.** Write the props as a type wrapped in `Readonly<...>`.

```tsx
// Fails: packages/acme/views/card/Card.tsx
export type CardProps = { title: string };
export interface BadgeProps {
  label: string;
}

// Passes
export type CardProps = Readonly<{ title: string }>;
```

**Why.** A view is a function of its props. When it changes them, it changes
data that its parent owns, and the parent does not know. `Readonly` lets the
compiler stop that. An interface cannot be wrapped, so a props interface
fails, with or without an `extends` clause or a type parameter. `Readonly`
inside the shape, as in `{ items: Readonly<string[]> }`,
also fails, because the props object itself can still be changed. Only types
whose name ends in `Props` are checked.

### `function-length`

**Fix.** Split the function where it mixes the outline with the detail. Keep
the steps in the function and move each step's detail into a function of its
own.

**Why.** A function over 80 lines does more than one thing at more than one
level, and a reader has to hold all of it at once. Lines are counted between
the braces of the body, blank lines and comments included, as Biome's own
`noExcessiveLinesPerFunction` counts them. Biome's rule takes one limit, and
this package needs two, an error and a warning, so both are GritQL rules.
Specs and tests are left out, because a test is often a long list of steps.

### `function-length-warning`

**Fix.** Check that the function stays at one level of detail. If it does, the
warning can stay.

**Why.** A warning at 51 lines shows a function growing before it fails the
build at 81. It does not fail CI.

## Development

`bun run check` type-checks and runs the tests. The tests install the
package's published files into a temporary project, as `npm install` would,
extend one config, and lint fixtures with Biome.

- [silent-failures/fails.ts](tests/fixtures/silent-failures/fails.ts) marks
  each line with the rule it must fail, and
  [silent-failures/passes.ts](tests/fixtures/silent-failures/passes.ts) must
  pass clean.
- `tests/fixtures/architecture/` holds two small repositories, `fails/` and
  `passes/`, checked by
  [tests/architecture.test.ts](tests/architecture.test.ts). The paths matter,
  because the config scopes each rule by path. `passes/` holds the files a
  rule must leave alone, such as a spec that reads the clock and a script that
  makes a request.
- [tests/all.test.ts](tests/all.test.ts) checks that the `all` config reports
  what the other two report, and nothing more.

A marker is a comment, `// expect: plugin/no-requests`. A line that breaks two
rules names both, separated by a comma. A new rule needs a failing line, and a
passing case where it applies.

Each GritQL rule is a `.grit` file in `rules/`, such as
[no-requests.grit](rules/no-requests.grit). Its message ends with its
config, its name and a link to its section here, and a test checks that the
section exists. [biome-manifest.json](biome-manifest.json) names the rules and
the three configs in `configs/`, such as
[architecture.json](configs/architecture.json), for Biome. The `architecture` config
scopes each rule with `includes`, because a GritQL rule applies to every file
a config loads it for.

[noEmptyBlockStatements]: https://biomejs.dev/linter/rules/no-empty-block-statements
[useErrorCause]: https://biomejs.dev/linter/rules/use-error-cause
[noUselessCatch]: https://biomejs.dev/linter/rules/no-useless-catch
[noCatchAssign]: https://biomejs.dev/linter/rules/no-catch-assign
[noUnsafeFinally]: https://biomejs.dev/linter/rules/no-unsafe-finally
[useThrowOnlyError]: https://biomejs.dev/linter/rules/use-throw-only-error
[useErrorMessage]: https://biomejs.dev/linter/rules/use-error-message
[noMissingThrow]: https://biomejs.dev/linter/rules/no-missing-throw
[usePromiseRejectErrors]: https://biomejs.dev/linter/rules/use-promise-reject-errors
[noFloatingPromises]: https://biomejs.dev/linter/rules/no-floating-promises
[noMisusedPromises]: https://biomejs.dev/linter/rules/no-misused-promises
