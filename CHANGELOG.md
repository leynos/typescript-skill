# Changelog

All notable changes to this project are documented in this file. The format
follows [Common Changelog](https://common-changelog.org/).

## Unreleased

### Added

- The catalogue spine: `typescript-router` with its routing matrix, the
  contract test suite, the TypeScript example gate under `examples/`, and the
  catalogue documents (`docs/skill-catalogue-status.md`,
  `docs/design-principles.md`, `docs/source-inventory.md`).
- The language core: `typescript-types-and-apis`, `typescript-data-and-state`,
  `typescript-boundaries-and-validation`, `typescript-errors-and-outcomes`,
  `typescript-async-and-concurrency`, and `typescript-modules-and-packaging`.
- The runtime and architecture skills: `browser-main-thread-performance`,
  `react-and-accessible-ui`, `node-bun-and-processes`, `electron-and-ipc`, and
  `arch-typescript-package-design`, with fixtures for a yielding scheduler and
  a typed IPC registry.
- The assurance layer: `typescript-testing` with the testing hierarchy and a
  compile-time type-test fixture, and `typescript-verification` as the
  question-first selector.
- Imported verification deep dives `fast-check` and `lemmascript`, now owned
  by `typescript-verification`
  ([ADR 0001](docs/adrs/adr-0001-verification-skill-ownership.md)).
- `typescript-quality-tools`, assigning one owner per static concern and
  specifying the `prefer-css-state` rule and browser preset for `df12-lints`,
  and `typescript-7-transition`, version-pinned to TypeScript 7.0.2
  ([ADR 0002](docs/adrs/adr-0002-typescript-7-versioned-boundary.md)).
- Imported deep dive `biome-typescript`, owned by `typescript-quality-tools`.
- Imported deep dives `zod4-typescript` and `effect-v4`, with manifests
  adapted to the catalogue's contract
  ([ADR 0003](docs/adrs/adr-0003-imported-skill-provenance.md)).
- `docs/routing-scenarios.md`, the router's evaluation set, with its contract
  test pinning the six design scenarios.
- Architecture decision records for verification ownership, the TypeScript 7
  versioned boundary, and imported-skill provenance.
- GitHub Actions workflows: `Markdown lint`, and `Tests`, which installs every
  external tool the Makefile calls and runs the same gates as `make check`, with
  `tests/test_ci_workflow.py` holding the two in agreement.

### Changed

- Harden the imported verification guidance against false assurance while
  retaining the reviewed contracts and fast-check 4.x guidance. The LemmaScript
  acceptance recipe now runs slow manifest entries through the prover,
  preserves reviewed contracts during proof repair, and distinguishes model
  assumptions from runtime evidence. fast-check examples preserve generator
  domains, observe stack values and ordering, and retain asynchronous
  completion and failures. Both skills state the claim, domain, trust and
  actual checked outcomes.
- Refresh LemmaScript to non-prerelease 0.6.18, with explicit release selection,
  exact toolchain pins, UTF-16 model choices and proof-integrity checks. Treat
  tractable consequential proofs as normal engineering work.
- Add schema and fixture contract guidance covering dependency reconciliation,
  Zod 4 defaults, canonical identity, nested overrides, atomic planning and
  deterministic parsed state. Execute the Zod 4.6.7 boundary examples in the
  standard example gate and retain compile-time escape-hatch counterexamples.
