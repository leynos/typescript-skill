---
name: lemmascript
description: >-
  Prove consequential TypeScript invariants with LemmaScript specifications
  and Dafny or Lean; connect proof models to production and runtime validation.
metadata:
  globs: "**/*.ts, **/LemmaScript-files.txt, **/*.dfy, **/*.lean"
---

# LemmaScript formal verification for TypeScript

LemmaScript is a verification toolchain for TypeScript. Ordinary TypeScript
carries `//@` specification comments; the `lsc` CLI generates formal artefacts
that a backend prover (Dafny, or Lean via Velvet 2) checks. The annotations are
comments — invisible to tsc, bundlers, and the runtime — and the annotated
TypeScript source remains the shipped production code. LemmaScript verifies a
formal model of that source; proofs apply only within the supported TypeScript
fragment and documented modelling assumptions. See
[`references/annotations.md`](references/annotations.md) for semantic limits:
`number` uses mathematical-integer rather than IEEE-754 semantics, Map/Record
values can differ at runtime, string semantics need explicit selection, lifted
method calls lose JavaScript short-circuit behaviour, and cross-file calls use
assumed contracts rather than body verification. UI/I/O/auth/clock/adapter code
is trusted unless separately covered.

Where fast-check samples inputs, LemmaScript proves the stated properties for
inputs admitted by the preconditions in its model. Treat proofs of tractable,
consequential invariants as ordinary engineering; keep the `fast-check` runtime
regression net alongside them. A small kernel is often a good first proof.

## When to apply

Apply when a property needs a proof within an explicit domain and a violation
is severe: invariant preservation across a state machine's actions,
conservation ("money never leaks"), soundness and completeness of a decision
procedure, security predicates (path-traversal containment, open-redirect
exclusion, permission-gate correctness), parser conservation, or
bounded-resource guarantees (no overbooking, rate-limit bounds).

Isolate the supported semantic kernel from `async`, framework dispatch, regex
and I/O. State its admitted domain and enforce model assumptions at runtime. Do
not claim IEEE-754 proofs from mathematical arithmetic. If verification is
blocked, record the actual unsupported construct, counterexample or failed
obligation and attempted representation changes. Unfamiliar tooling, a short
algorithm or the existence of sampled tests does not justify deferring a
tractable proof. Do not weaken the contract to make verification succeed.

## Installation and prerequisites

Node.js ≥ 18; use a pinned, compatible Dafny 4.x release. The checked upstream
workflow uses Dafny 4.11.0. The optional Lean source workspace needs `elan`,
Velvet 2 and the release's pinned Lean/Lake dependencies.

The latest non-prerelease npm release checked on 6 December 2026 is **0.6.18**.
Recheck registry versions and upstream metadata when adopting or updating it;
exclude prerelease versions, then pin the selected version exactly. Upstream's
“Tech Preview” maturity label is distinct from a SemVer beta. See the
[release procedure](references/workflow.md#release-selection-and-pinning).

```bash
npm install --save-dev --save-exact lemmascript@0.6.18
npx --no-install -- lsc version
```

Use the project's package manager and lockfile, or an approved isolated tool
manifest and lockfile. Pin transitive tool resolution and retain package
integrity; an exact ephemeral `npx` package is not a complete reproducibility
policy. Use a pinned source checkout only to investigate a concrete tool bug or
a backend that requires it, and keep toolchain fixes separate.

## Core concepts

Annotate the function, then generate and verify:

```typescript
export function firstIndexOf(arr: number[], target: number): number {
  //@ verify
  //@ requires Number.isSafeInteger(target)
  //@ requires forall(k: nat, k < arr.length ==> Number.isSafeInteger(arr[k]))
  //@ ensures \result >= -1 && \result < arr.length
  //@ ensures \result === -1 ==> forall(k: nat, k < arr.length ==> arr[k] !== target)
  //@ ensures \result >= 0 ==> arr[\result] === target
  //@ ensures \result >= 0 ==> forall(k: nat, k < \result ==> arr[k] !== target)
  let i = 0;
  while (i < arr.length) {
    //@ invariant 0 <= i && i <= arr.length
    //@ invariant forall(k: nat, k < i ==> arr[k] !== target)
    //@ decreases arr.length - i
    if (arr[i] === target) return i;
    i = i + 1;
  }
  return -1;
}
```

The empty array is admitted and returns `-1`; do not exclude it to ease proof.
Callers must establish the safe-integer preconditions at runtime or through
verified calls; specification comments do not validate incoming numbers.

```sh
npx --no-install -- lsc gen --backend=dafny src/find.ts
npx --no-install -- lsc check --backend=dafny src/find.ts
npx --no-install -- lsc regen --backend=dafny src/find.ts
```

Key pieces:

- `//@ verify` opts a function in; once any function in a file has it,
  only marked functions are extracted.
- `//@ requires` / `//@ ensures` are the contract; `\result` names the
  return value; `==>` is implication; `forall(k, P)` / `exists(k, P)` quantify.
- `//@ invariant` and `//@ decreases` go at the top of the loop body.
- Pure functions (no loops, no mutation) are callable from other
  functions' specs; `//@ pure` forces the classification.
- Unmodellable calls can use `//@ extern`, `//@ havoc` or `//@ autohavoc`.
  Externs are deterministic by default; an explicit impure model admits varying
  results. None verifies the omitted behaviour or state effects. Review
  contracts, discarded calls and runtime enforcement.

The complete annotation surface, the spec expression language, and the semantic
gotcha list live in [`references/annotations.md`](references/annotations.md).

## The edit loop (Dafny backend)

`lsc gen` produces two files beside the source: `foo.dfy.gen` (always
regeneratable — never edit) and `foo.dfy` (source of truth — add helper lemmas,
ghost predicates, `assert` nudges here). The diff between them must be
**additions only**; `lsc check` also rejects proof-bypassing additions. This
does not audit trusted assumptions in the original annotations or dependencies.
After editing the TypeScript, run `regen`; deleting and generating fresh
discards proof work. Diagnose whether the implementation, proof, model or
contract is wrong. Preserve the reviewed domain and promises during proof
repair. A stronger `requires` or weaker `ensures` changes the specification:
justify it from requirements and real callers, and retain the original
counterexample or explicit exclusion.

The full workflow — backend choice, Lean's four-file scheme, proof debugging
flags, CI wiring, and brownfield strategy — lives in
[`references/workflow.md`](references/workflow.md).

## Anti-patterns

- **Reaching for `//@ assume` to silence a failure.** It tells the
  prover to trust the obligation. After `havoc` it still needs a verified
  callee guarantee, runtime enforcement, or an explicitly conditional claim.
- **Refactoring production code "for clarity" during brownfield
  verification.** Prefer in-place annotation. An unchanged source establishes
  identity, not that extraction preserves every runtime behaviour.
- **Editing `.dfy.gen`.** It is regenerated; changes vanish. Edit the
  `.dfy`.
- **Deleting `.dfy` files to "start clean".** Proof work lives there;
  `regen`'s three-way merge preserves it.
- **Verifying a parallel model instead of the real function.** Prefer
  in-place annotation. A `//@ declare-type` shadow needs an explicit runtime
  correspondence; it is a trusted abstraction, not an automatic proof bridge.
- **Proving what the spec doesn't say.** Write the `//@ contract`
  intent line and check the `ensures` actually expresses it — a theorem about
  the wrong predicate verifies happily.

## Project integration

- **State the trust boundary in the README**: which functions are
  proved, and which surrounding layers (UI, I/O, auth, clock) are trusted. Case
  studies do this plainly; follow suit.
- **Track verified files in `LemmaScript-files.txt`** (one file per
  line, optional timeout and flags). For acceptance, run the pinned package's
  `lsc check --backend=dafny --slow`, or `tools/check.sh dafny-slow` from its
  checkout. Ordinary batch checking skips proving entries above 60 seconds.
  Reconcile expected functions and backends; `--slow` does not select them.
- **Start small in brownfield code**: pure helpers, predicates,
  parsers without I/O. Grow towards the invariant-bearing core.
- **Keep fast-check properties alongside proofs.** They exercise the
  production runtime, challenge specifications and cover boundary code outside
  the proof. Passing samples do not replace a universal claim.
- **Land toolchain fixes separately.** When the tech preview needs a
  patch, retain the reproducer, pin the patched revision and propose the
  toolchain fix separately. Do not silently switch acceptance to `main`.

## Evidence for the claim

State the intended behaviour, production entry point and admitted inputs or
states in an existing proof comment or PR. Identify assumptions, abstractions
and trusted code; establish their guarantees or keep the claim conditional. Use
admissible witnesses for relevant boundaries and a meaningful wrong behaviour
that the check must reject. A witness shows nonemptiness, not domain
completeness. Record revision, tool/configuration, selected targets and actual
outcomes; generated, skipped or unresolved work remains unverified. Connect
separate models to production through a stated relation and focused runtime
tests. See the workflow's acceptance and runtime-boundary guidance.

## Hard-won lessons

- **The spec is the product.** Provers check the written specification, not
  the intended one. Review `ensures` clauses as adversarially as code.
- **`number` is a mathematical integer** in the model (floats become
  `real`). Enforce integral inputs and prove intermediate values fit the
  runtime representation. Mathematical correctness alone does not establish
  binary64 behaviour or overflow safety.
- **Missing invariants live in the TypeScript.** The LLM/prover loop
  can supply tactics and lemmas in the `.dfy`, but a missing `//@ invariant`
  must be added in the source and regenerated.
- **Refinement scales.** For loop-heavy code, prove the method equals
  a pure recursive spec (`result == range_spec(...)`), then prove properties of
  the spec within that model; runtime correspondence remains a separate
  obligation.
- **Verification conditions are cheap to split.**
  `dafny verify --filter-symbol=...` and `--isolate-assertions` turn one opaque
  timeout into named, tractable obligations.

## References

- [LemmaScript 0.6.18 source](https://github.com/midspiral/LemmaScript/tree/125e9a975acd329da97d20de208ff3748cba331b)
  — SPEC.md, SPEC_DAFNY.md, DESIGN.md, GETTING_STARTED.md and examples.
- [Announcement post](https://midspiral.com/blog/lemmascript-a-verification-toolchain-for-typescript/)
  and [lemmascript.org](https://lemmascript.org/).
- Worked case studies:
  [hono-lemmascript](https://github.com/midspiral/hono-lemmascript)
  (brownfield, CVE-driven),
  [clear-split-lemmascript](https://github.com/midspiral/clear-split-lemmascript)
  (greenfield, dual-backend),
  [collab-todo-lemmascript](https://github.com/midspiral/collab-todo-lemmascript)
  (verified domain model behind a React app).
- [`references/annotations.md`](references/annotations.md) for the
  annotation surface, spec language, and gotchas.
- [`references/workflow.md`](references/workflow.md) for the edit
  loop, backends, CI, and brownfield strategy.
- Sampled-input testing as the complementary adversary lives in
  [`../fast-check/SKILL.md`](../fast-check/SKILL.md).
