# Changelog

## [0.4.3](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.4.2...rag-local@v0.4.3) (2026-12-08)


### Fixes

* **rag:** embedding calls are split into batches, and a failed scan no longer ends the watcher ([#219](https://github.com/lekman/ai-toolkit/issues/219)) ([4b84162](https://github.com/lekman/ai-toolkit/commit/4b84162e9c5f59442f4ff6e784b3cbface868262))

## [0.4.2](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.4.1...rag-local@v0.4.2) (2026-09-18)


### Fixes

* close the two remaining file-system races ([#73](https://github.com/lekman/ai-toolkit/issues/73)) ([4c41cc4](https://github.com/lekman/ai-toolkit/commit/4c41cc468cfb4290073c79def3d583c31b659b99))

## [0.4.1](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.4.0...rag-local@v0.4.1) (2026-08-22)


### Fixes

* **rag:** stop IQ reporting "not registered" when it could not check ([#51](https://github.com/lekman/ai-toolkit/issues/51)) ([7a80fad](https://github.com/lekman/ai-toolkit/commit/7a80fad320494c1527adddc3bd3225f668c33a6b))

## [0.4.0](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.3.2...rag-local@v0.4.0) (2026-08-22)


### Features

* **rag:** exclude scratch folders and guard the reconcile ([#43](https://github.com/lekman/ai-toolkit/issues/43)) ([c2521be](https://github.com/lekman/ai-toolkit/commit/c2521be8042c431c9d1b0cf2527c6c0c6e1dc377))

## [0.3.2](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.3.1...rag-local@v0.3.2) (2026-08-19)


### Fixes

* **rag:** verify OQ exclusions against the canonical rule, not a copy ([#29](https://github.com/lekman/ai-toolkit/issues/29)) ([b7baafb](https://github.com/lekman/ai-toolkit/commit/b7baafb4dfd92f25d46f63d4ce531db29fd5d3bb))

## [0.3.1](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.3.0...rag-local@v0.3.1) (2026-08-18)


### Fixes

* **rag:** stop IQ failing after a deliberate agent restart ([#27](https://github.com/lekman/ai-toolkit/issues/27)) ([b200fd7](https://github.com/lekman/ai-toolkit/commit/b200fd7bc4048567698d12f5a33296019fc4f7b6))

## [0.3.0](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.2.0...rag-local@v0.3.0) (2026-08-18)


### Features

* **rag:** serve the index over MCP on a private interface ([#22](https://github.com/lekman/ai-toolkit/issues/22)) ([eb554c3](https://github.com/lekman/ai-toolkit/commit/eb554c308f5ec6dd331bd41b68e50fea23075ce3))

## [0.2.0](https://github.com/lekman/ai-toolkit/compare/rag-local@v0.1.0...rag-local@v0.2.0) (2026-08-18)


### Features

* **rag:** add scheduled maintenance, and fix the check it exposed ([59e52ad](https://github.com/lekman/ai-toolkit/commit/59e52ad0f30396a23a3188720a236739146b872e))


### Fixes

* **dependabot:** Bump @types/node from 22.20.1 to 26.2.0 ([#7](https://github.com/lekman/ai-toolkit/issues/7)) ([7b8fe18](https://github.com/lekman/ai-toolkit/commit/7b8fe185a263cccf7ad64ad230e7ba7b9b495bc9))
* **rag:** let the maintenance run write its own report ([#12](https://github.com/lekman/ai-toolkit/issues/12)) ([41b22f6](https://github.com/lekman/ai-toolkit/commit/41b22f658e41eccd7138bc4a70c4fc53f1ac15a6))
* **rag:** stop rewriting rows the store already holds ([f3dded9](https://github.com/lekman/ai-toolkit/commit/f3dded9080d1496ebd1882a1e36d053d3eabef16))
