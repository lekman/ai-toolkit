# @lekman/biome-config

Biome rules that fail on code which hides an error. A swallowed error is
cheap to write and expensive to find. The code runs, returns an empty value,
and the failure shows up later somewhere else. These rules stop it at lint
time, on every change, so no review has to look for it.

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
  "extends": ["@lekman/biome-config/configs/silent-failures"]
}
```

The config turns on the rules below as errors and loads the two GritQL rules
this package adds. Your own `biome.json` is read after the config, so a rule
you set there wins.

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

## Rules

| Rule                                                         | Fails on                                                      | Fix                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------- |
| [`catch-returns-fallback`](#catch-returns-fallback)          | `catch { return null; }`, and `[]`, `{}`, `false`, `""`, `0`  | Rethrow with `{ cause }`, or log before the fallback    |
| [`promise-catch-fallback`](#promise-catch-fallback)          | `.catch(() => [])`, and `null`, `{}`, `false`, `""`, `0`      | Log in the handler, or let the rejection reach a caller |
| [`noEmptyBlockStatements`][noEmptyBlockStatements]           | `catch {}` and any other empty block                          | Handle the error, or write a comment that says why      |
| [`useErrorCause`][useErrorCause]                             | `throw new Error(msg)` inside a catch, without the error      | `throw new Error(msg, { cause: error })`                |
| [`noUselessCatch`][noUselessCatch]                           | A catch that only rethrows                                    | Remove the try and catch                                |
| [`noCatchAssign`][noCatchAssign]                             | Assigning to the caught error                                 | Use a new variable                                      |
| [`noUnsafeFinally`][noUnsafeFinally]                         | `return` or `throw` in `finally`, which replaces the error    | Move it out of `finally`                                |
| [`useThrowOnlyError`][useThrowOnlyError]                     | `throw "failed"`, which has no stack trace                    | `throw new Error("failed")`                             |
| [`useErrorMessage`][useErrorMessage]                         | `new Error()` with no message                                 | Say what failed                                         |
| [`noMissingThrow`][noMissingThrow] (nursery)                 | `new Error(msg)` that is never thrown                         | Throw it                                                |
| [`usePromiseRejectErrors`][usePromiseRejectErrors] (nursery) | `reject("failed")`                                            | `reject(new Error("failed"))`                           |
| [`noFloatingPromises`][noFloatingPromises] (nursery)         | A promise that is neither awaited, returned nor handled       | `await` it, return it, or mark it with `void`           |
| [`noMisusedPromises`][noMisusedPromises] (nursery)           | An async callback where nothing waits for it, as in `forEach` | Use `for...of` with `await`, or `Promise.all`           |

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

## Development

`bun run check` type-checks and runs the tests. The tests install the
package's published files into a temporary project, as `npm install` would,
and lint two fixtures. Each marked line of
[tests/fixtures/fails.ts](tests/fixtures/fails.ts) names the rule it must
fail, and [tests/fixtures/passes.ts](tests/fixtures/passes.ts) must pass
clean. A new rule needs a failing line in one and a passing case in the
other.

The GritQL rules are
[catch-returns-fallback.grit](rules/catch-returns-fallback.grit) and
[promise-catch-fallback.grit](rules/promise-catch-fallback.grit). The config is
[silent-failures.json](configs/silent-failures.json), and
[biome-manifest.json](biome-manifest.json) names all three for Biome.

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
