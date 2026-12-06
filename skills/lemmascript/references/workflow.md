# LemmaScript workflow: backends, edit loop, CI, brownfield strategy

## Contents

- [Choosing a backend](#choosing-a-backend)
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

**Dafny is the primary backend** and the default. It has the fuller feature set
(classes, `havoc`, `assume`, `perm`, most string/sequence helpers), the `regen`
merge workflow, and is currently the easier target for LLM-assisted proof
completion. **Lean** (via the Velvet and Loom forks) is stronger for inductive
proofs and offers a richer proof language, but automation is harder and several
features are absent. Gate backend-specific files with a file-level
`//@ backend dafny` directive. Several case studies prove the same annotated
source in both.

## CLI

```sh
npx --yes --package=lemmascript@0.5.22 -- lsc gen   --backend=dafny src/foo.ts   # generate artefacts
npx --yes --package=lemmascript@0.5.22 -- lsc check --backend=dafny src/foo.ts   # gen + additions-only check + dafny verify
npx --yes --package=lemmascript@0.5.22 -- lsc regen --backend=dafny src/foo.ts   # regenerate: three-way merge (Dafny)
npx --yes --package=lemmascript@0.5.22 -- lsc extract src/foo.ts                 # dump Raw IR JSON (debugging)
npx --yes --package=lemmascript@0.5.22 -- lsc info    src/foo.ts                 # JSON summary of verified functions
```

Useful flags: `--time-limit=<s>` (per-verification-condition limit) and
`--extra-flags=...` (passed to the prover verbatim). When working against a
source checkout (recommended for brownfield work), replace `npx lsc` with
`npx tsx ../LemmaScript/tools/src/lsc.ts`; `tsx` picks up toolchain edits with
no build step.

## File structure

### Dafny (two files per source)

_Table 1: Dafny source and proof artefacts._

| File          | Generated?  | Purpose                                                                                                                               |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `foo.ts`      | —           | TypeScript source with `//@` annotations                                                                                              |
| `foo.dfy.gen` | Yes         | Generated Dafny; merge base. **Never edit.**                                                                                          |
| `foo.dfy`     | Seeded once | Source of truth: the generated code plus proof additions (helper lemmas, ghost predicates, asserts, `modifies` clauses, spec bodies). |

The diff `foo.dfy.gen` → `foo.dfy` must be **additions only**; `lsc check`
enforces it as a structural drift check. It does not establish the soundness of
the additions; see [Trust and non-vacuity](#trust-and-non-vacuity). Large proof
developments often move lemmas to a separate handwritten file.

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
2. Run `dafny verify src/foo.dfy`.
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
assumptions. Audit any added trust instead of assuming every additive change is
checked. A missing loop invariant belongs in the TypeScript and needs `regen`.

## Proof techniques that recur across case studies

- **Refinement**: write a pure recursive spec that mirrors the loop
  one branch per case, prove `method == spec` once, then prove properties of
  the spec — everything transfers.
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
- Clone LemmaScript as a sibling directory and start any coding agent
  in the **parent** directory so it can edit both trees; point it at the
  repository's AGENTS.md.
- Expect toolchain gaps (tech preview): unsupported methods, missed
  narrowing, generated Dafny that fails to typecheck. Fixes usually land in
  `tools/src/transform.ts`, `peephole.ts`, `dafny-emit.ts`, or `types.ts` — in
  a separate PR from the project change.
- Keep existing tests green; the annotations are comments, so the
  production build is untouched by construction.

## CI

The 0.5.22 batch runner reads `LemmaScript-files.txt` — one selected file per
line, optionally followed by a Dafny timeout and extra flags:

```plaintext
src/utils/cookie.ts
src/middleware/ip-restriction/verified.ts 120
src/utils/ipaddr.verified.ts 30 --isolate-assertions
```

For acceptance, invoke the pinned package from the directory containing that
manifest:

```bash
npx --yes --package=lemmascript@0.5.22 -- lsc check --backend=dafny --slow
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
well as LemmaScript; review relevant soundness fixes when updating them.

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
runtime condition, or an explicitly conditional claim. The additions-only check
rejects deleted generated lines; an added contradictory assumption can still
make later obligations vacuous. Review additions semantically.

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

The pinned [batch implementation][batch], [wrapper][wrapper] and
[additions checker][additions] establish the command semantics above. The
[Notional postmortem][notional] motivates negative controls for the property;
the [Silo postmortem][silo] motivates preserving reachable inputs. These are
specific failure mechanisms collected by [formalverification.fail][collection],
not evidence that every verification tool or application has the same defect.

[batch]: https://github.com/midspiral/LemmaScript/blob/46ba07fb624d329374b4fc4219428d8a19226daa/tools/src/lsc.ts
[wrapper]: https://github.com/midspiral/LemmaScript/blob/46ba07fb624d329374b4fc4219428d8a19226daa/tools/check.sh
[additions]: https://github.com/midspiral/LemmaScript/blob/46ba07fb624d329374b4fc4219428d8a19226daa/tools/src/dafny-commands.ts
[notional]: https://www.certora.com/blog/post-mortem-analysis-of-the-notional-finance-vulnerability
[silo]: https://medium.com/certora/silo-finance-post-mortem-3b690fffeb08
[collection]: https://formalverification.fail/
