# LemmaScript workflow: backends, edit loop, CI, brownfield strategy

## Contents

- [Choosing a backend](#choosing-a-backend)
- [Release selection and pinning](#release-selection-and-pinning)
- [CLI](#cli)
- [File structure](#file-structure)
- [The edit loop](#the-edit-loop-dafny)
- [Proof techniques](#proof-techniques-that-recur-across-case-studies)
- [Brownfield strategy](#brownfield-strategy)
- [CI and acceptance](#ci)
- [Trust and non-vacuity](#trust-and-non-vacuity)
- [Incremental adoption boundary](#incremental-adoption-boundary)
- [Sources](#sources)

## Choosing a backend

**Dafny is the default backend.** Select it for the supported TypeScript kernel
and its additions-only regeneration workflow. Select Lean when the obligations
and supported fragment benefit from its proof language; use the release's
Velvet 2 source workspace and pinned Lean/Lake dependencies. Do not infer
support from an old skill or example. Check the pinned specifications and a
small representative kernel. A file-level `//@ backend dafny` directive selects
that backend; acceptance must account for excluded files.

## Release selection and pinning

As checked on 6 December 2026, npm's highest published non-prerelease version
and `latest` distribution tag both resolve to **0.6.18**. Its npm `gitHead` and
Git tag `v0.6.18` resolve to commit `125e9a975acd329da97d20de208ff3748cba331b`.
The repository has no GitHub Release objects; use the npm registry and matching
upstream tag, not that empty list. The project's “Tech Preview” label describes
maturity, not a beta version.

At adoption or upgrade:

1. Read published versions and dist-tags; exclude SemVer prereleases such as
   `-beta`, `-rc` and `-dev`. Compare versions numerically, not lexically.
2. Confirm the highest non-prerelease is published and not deprecated. Record
   its release date, package integrity, upstream commit and lookup date. If the
   tag, registry or claimed release disagree, resolve the discrepancy.
3. Pin that exact version in the approved project or isolated tool manifest,
   with a lockfile covering transitive dependencies. Use frozen installation
   locally and in CI. Do not use a moving `latest`, range or branch at proof
   acceptance. An ephemeral exact-package invocation alone leaves dependency
   resolution outside the project's lockfile.
4. Read the pinned specifications and changes since the former pin. Regenerate
   and reverify every affected target. Update all commands, references and
   semantic caveats together; annotate old evidence as historical.

```bash
npm view lemmascript versions dist-tags --json
npm view lemmascript@0.6.18 engines dist.integrity gitHead deprecated --json
npm install --save-dev --save-exact lemmascript@0.6.18
npx --no-install -- lsc version
```

Use the repository's actual package manager. The npm commands show an approved
local development-tool installation, not permission to add production
dependencies. Pin Node, Dafny and its supporting toolchain too. The upstream
0.6.18 workflow uses Node 24, .NET 8 and Dafny 4.11.0; its mutable action tags
and `ls-ref: main` defaults are not a reproducible consumer configuration.

## CLI

```bash
npx --no-install -- lsc gen --backend=dafny src/foo.ts
npx --no-install -- lsc check --backend=dafny src/foo.ts
npx --no-install -- lsc regen --backend=dafny src/foo.ts
npx --no-install -- lsc extract src/foo.ts
npx --no-install -- lsc info --typed src/foo.ts
npx --no-install -- lsc config src/foo.ts
```

`gen` only generates. `gen-check` also checks maintained additions but does not
invoke a prover. `check` generates, checks additions and invokes the selected
prover, subject to the batch selection rules below. `regen` performs a
three-way merge preserving proof work. Inspect effective options with `config`.

Use `--time-limit=<s>` for the per-verification-condition limit and
`--extra-flags=...` for documented prover options. An explicit batch time limit
also enables verification of long-running entries. Pin any source checkout used
to reproduce a tool bug, and invoke its own locked dependencies; do not install
an unpinned `tsx` or silently switch the acceptance toolchain.

## File structure

### Dafny (two files per source)

_Table 1: Dafny source and proof artefacts._

| File          | Generated?  | Purpose                                                                                                                               |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `foo.ts`      | —           | TypeScript source with `//@` annotations                                                                                              |
| `foo.dfy.gen` | Yes         | Generated Dafny; merge base. **Never edit.**                                                                                          |
| `foo.dfy`     | Seeded once | Source of truth: the generated code plus proof additions (helper lemmas, ghost predicates, asserts, `modifies` clauses, spec bodies). |

The diff `foo.dfy.gen` → `foo.dfy` must be **additions only**; `lsc check`
enforces it and rejects proof-bypassing additions. It does not audit every
assumption in source annotations or imported contracts; see
[Trust and non-vacuity](#trust-and-non-vacuity). Register separate handwritten
lemmas with `proof-files` in `lemmascript.json`, keyed by their TypeScript
source, so the same acceptance invocation verifies them. `proof-dir` may move
the generated and maintained pairs together under a mirrored directory tree.

### Lean (four files per source)

_Table 2: Lean generated definitions and handwritten proofs._

| File             | Generated? | Purpose                                    |
| ---------------- | ---------- | ------------------------------------------ |
| `foo.types.lean` | Yes        | Type definitions and `Pure` namespace defs |
| `foo.def.lean`   | Yes        | Velvet `method` definitions                |
| `foo.spec.lean`  | No         | Ghost definitions and helper lemmas        |
| `foo.proof.lean` | No         | `prove_correct` with proof tactics         |

Regenerating the generated pair never destroys work in the handwritten pair.
Verify with `lake build`.

## The edit loop (Dafny)

1. Annotate the function (`//@ verify`, `requires`, `ensures`) and run
   `lsc regen --backend=dafny src/foo.ts`.
2. Run the pinned `lsc check --backend=dafny src/foo.ts`, including registered
   proof files and the additions check. Direct Dafny commands below are focused
   diagnostics, not a replacement for acceptance.
3. On failure, diagnose the implementation, proof, model or contract:
   - **In the `.ts`**: repair the implementation or add a missing
     `//@ invariant` or `//@ decreases`. Then `regen`; retain proof additions.
   - **In the `.dfy`**: add a helper lemma, a ghost predicate, or a
     nudging `assert`. Purely additive.
   - Preserve the reviewed domain and promises during proof repair. A stronger
     `requires` or weaker `ensures` is a specification change: justify it from
     requirements and real callers. Retain the counterexample as a regression
     or explain why the API deliberately excludes it.
4. For stubborn obligations, narrow the search:

   ```sh
   dafny verify --filter-symbol=myFunction_ensures src/foo.dfy
   dafny verify --isolate-assertions src/foo.dfy
   dafny verify --isolate-assertions --verification-time-limit 180 src/foo.dfy
   ```

An LLM may propose proof steps; the prover checks obligations under the stated
assumptions. Audit source-level trust as well as maintained additions. Add a
missing loop invariant in the TypeScript and regenerate. Do not strengthen
preconditions, drop a postcondition, add an axiom or omit a failing target
merely to obtain a green run.

## Proof techniques that recur across case studies

- **Refinement**: write a pure recursive spec that mirrors the loop
  one branch per case, prove `method == spec` once, then prove properties of
  the spec under that equality and admitted model. Runtime correspondence still
  needs the separately stated boundary evidence.
- **Snapshot ghost state**: `//@ ghost let original = xs` before a
  mutating loop turns invariant preservation into frame reasoning against a
  constant instead of set-subtraction over mutating state.
- **Permutation invariance**: prove a fold is a homomorphism from
  concatenation to addition, then lift order-independence with `perm(a, b)`.
- **In-place over parallel models**: prefer annotating the real
  function. Where a type resists import, shadow it with `//@ declare-type`
  (e.g. replace a function-valued field with plain data) so the shipped
  function remains the proof target.
- **Composition proofs**: encode ordering requirements (decode
  _before_ check) as a single obligation over the composed pipeline so a
  reordered implementation fails the proof.

## Brownfield strategy

- Start with small pure functions: string helpers, predicates,
  parsers without I/O. Security predicates and CVE-shaped checks are high-value
  early targets.
- Treat tractable, consequential invariant proofs as ordinary implementation
  work. A small kernel, existing property tests or an agent's unfamiliarity
  with the tool is not a technical reason to omit a proof.
- Begin with the pinned package. If a concrete translation bug blocks work,
  retain a minimal reproducer and inspect a sibling source checkout pinned to
  the same release. Propose the toolchain fix separately; record any temporary
  patched commit and reverify it in CI before making acceptance claims.
- When a representation obstructs verification, consider a small production
  refactor that preserves the required behaviour. Keep a separate refactor
  commit and regression evidence; do not switch to an unrelated model.
- Record an actual unsupported construct, failed obligation and attempted
  approaches before escalating a proof deferral. Preserve the domain and
  promises while discussing alternatives.
- Keep existing runtime tests green. Annotations are comments, but any changes
  to implementation, validation or policy need their own runtime evidence.

## CI

The 0.6.18 batch runner reads `LemmaScript-files.txt` — one selected file per
line, optionally followed by a Dafny timeout and extra flags:

```plaintext
src/utils/cookie.ts
src/middleware/ip-restriction/verified.ts 120
src/utils/ipaddr.verified.ts 30 --isolate-assertions
```

For acceptance, invoke the pinned package from the directory containing that
manifest:

```bash
npx --no-install -- lsc check --backend=dafny --slow
```

When using a pinned LemmaScript source checkout, its equivalent wrapper is
`tools/check.sh dafny-slow`; use the checkout's actual path. Ordinary
`check --backend=dafny` or `check.sh dafny` downgrades manifest entries above
60 seconds to generation plus additions-only checking. It does not prove them.
`--slow` closes that downgrade, not other omissions in the verification scope.

Reconcile the intended file, function and backend set with the completed
checks. Add every required file to the manifest; account for backend skips,
selective `//@ verify`, skipped declarations and cross-file axioms. Generation,
an excluded target, a timeout or a missing prover is not proof completion.
Record the revision, tool/backend versions, configuration and actual results in
the existing PR or proof record. Pin the prover and its supporting toolchain as
well as LemmaScript; review relevant soundness fixes when updating them. Use
full commit pins for actions and a visible proof job without ignored failures.
A separate proof job is acceptable; ordinary test success is not proof success.
Check regeneration drift in generated and maintained artefacts, including
untracked generated files, and ensure independent proof files are selected.

Validate this recipe with a tiny intentionally false postcondition in a file
whose manifest timeout is 120 seconds. The acceptance invocation must reach the
prover and reject that obligation; a generation error, unavailable prover or
timeout does not count. Also confirm that an intended target excluded by a
backend or selection change remains visible as unverified. The 120-second
allowance need not make the deliberately false check slow.

## Trust and non-vacuity

Inventory assumptions and dependencies that affect the claim: `//@ assume`,
explicit and automatic externs, `skip`, havoc constraints, type shadows,
handwritten axioms and disabled checks. On Lean, inspect admissions such as
`sorry`, custom axioms and native evaluation; distinguish the trust they add
from kernel checking. Keep legitimate trusted boundaries narrow and visible.

An assumption after havoc needs a verified callee guarantee, an enforced
runtime condition, or an explicitly conditional claim. In 0.6.18, the
additions-only checker rejects added `assume`, `expect`, `decreases *`, axiom
and extern attributes, proof-disabling attributes, generated-header `requires`
changes and injected verifier-option headers. Do not bypass it or edit
generated lines. It still does not reject every trust-bearing annotation in the
original TypeScript, generated helper or external contract. Audit those sources
and any standalone proof files semantically.

Establish concrete or constructed witnesses for material preconditions and
outcomes without assuming those same witness facts. Include relevant boundary
classes. A witness establishes nonemptiness, not that the whole production
domain remains admitted. Challenge an important property with a meaningful
wrong behaviour and require failure of the intended obligation. Inability to
prove `false` alone is not evidence of satisfiability; solver incompleteness or
timeout can produce that result too.

## Incremental adoption boundary

Verification need not cover the entire codebase. Proof applies within declared
contracts and model semantics; runtime claims also need evidence for that
correspondence. Establish preconditions through verified callers, runtime
guards or explicit conditional scope. Exercise real wrappers and conversions
with focused bridge tests, and state their sampled domain. UI, I/O, auth, clock
and adapter behaviour remains trusted unless separately covered. The
[annotation reference](annotations.md#connect-model-assumptions-to-runtime)
describes the pin's numeric, representation and external-call obligations.

## Sources

The [registry metadata][registry], pinned [shared specification][spec],
[Dafny specification][dafny] and [upstream workflow][ci] establish the release
and modelling choices. The [batch implementation][batch], [wrapper][wrapper]
and [additions checker][additions] establish the command semantics. The
[Notional postmortem][notional] motivates negative controls for the property;
the [Silo postmortem][silo] motivates preserving reachable inputs. These are
specific failure mechanisms collected by [formalverification.fail][collection],
not evidence that every verification tool or application has the same defect.

[registry]: https://registry.npmjs.org/lemmascript/0.6.18
[spec]: https://github.com/midspiral/LemmaScript/blob/125e9a975acd329da97d20de208ff3748cba331b/SPEC.md
[dafny]: https://github.com/midspiral/LemmaScript/blob/125e9a975acd329da97d20de208ff3748cba331b/SPEC_DAFNY.md
[ci]: https://github.com/midspiral/LemmaScript/blob/125e9a975acd329da97d20de208ff3748cba331b/.github/workflows/verify.yml
[batch]: https://github.com/midspiral/LemmaScript/blob/125e9a975acd329da97d20de208ff3748cba331b/tools/src/lsc.ts
[wrapper]: https://github.com/midspiral/LemmaScript/blob/125e9a975acd329da97d20de208ff3748cba331b/tools/check.sh
[additions]: https://github.com/midspiral/LemmaScript/blob/125e9a975acd329da97d20de208ff3748cba331b/tools/src/dafny-commands.ts
[notional]: https://www.certora.com/blog/post-mortem-analysis-of-the-notional-finance-vulnerability
[silo]: https://medium.com/certora/silo-finance-post-mortem-3b690fffeb08
[collection]: https://formalverification.fail/
