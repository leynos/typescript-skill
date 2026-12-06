# LemmaScript annotations, spec language, and gotchas

Condensed from [SPEC.md at the 0.5.22 pin][spec]. All annotations are comments
beginning `//@` (followed by a space) in ordinary TypeScript.

## Contents

- [Annotation surface](#annotation-surface)
- [Spec expression language](#spec-expression-language)
- [Supported TypeScript fragment](#supported-typescript-fragment)
- [Purity](#purity)
- [Gotchas](#gotchas)
- [Connect model assumptions to runtime](#connect-model-assumptions-to-runtime)
- [Sources](#sources)

## Annotation surface

### File-level directives (top of file, column 0)

_Table 1: File selection and abstraction directives._

| Annotation          | Meaning                                                                                                                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `//@ backend dafny` | Restrict the file to one backend. Files are silently skipped when `lsc` runs with a different `--backend`. Required for Dafny-only features (classes, `havoc`, `assume`, `perm`, bitwise encodings). |
| `//@ safe-slice`    | Give two-arg `slice(lo, hi)` JavaScript clamping semantics via a `SafeSlice` helper. Without it, slices require provable `0 <= lo <= hi <= length`.                                                  |
| `//@ autohavoc`     | Abstract every unmodellable expression in the file to a nondeterministic value (Dafny only; see below).                                                                                              |

### Function contracts (before the first statement of the body)

_Table 2: Function contracts and type overrides._

| Annotation          | Meaning                                                                                                                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `//@ verify`        | Opt this function into verification. Once any function in a file carries it, only marked functions are extracted (types and module `const`s are always extracted).                                                                                                               |
| `//@ requires E`    | Precondition.                                                                                                                                                                                                                                                                    |
| `//@ ensures E`     | Postcondition; `\result` names the return value.                                                                                                                                                                                                                                 |
| `//@ contract text` | Natural-language intent. Never reaches the prover; checked against `ensures` by the external `lemmascript-claimcheck` tool.                                                                                                                                                      |
| `//@ decreases E`   | Termination metric (also valid on loops). Accepts well-founded measures: naturals, lexicographic tuples.                                                                                                                                                                         |
| `//@ type x nat`    | Type override for a variable — most often `nat` for indices and counters. Also usable as a leading comment on type aliases and a trailing comment on interface fields. `//@ type T (==)` adds a Dafny equality constraint to a generic parameter (needed for `===` on generics). |

### Loop annotations (before the first statement of the loop body)

_Table 3: Loop invariants and termination annotations._

| Annotation        | Meaning                                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `//@ invariant E` | Loop invariant.                                                                                                                                                                          |
| `//@ decreases E` | Loop termination metric.                                                                                                                                                                 |
| `//@ done_with E` | Post-loop condition for loops containing `break`. Required on the Lean backend (Velvet otherwise assumes the negated loop condition, which is wrong with `break`); unnecessary on Dafny. |

### Declaration-site annotations (before the function declaration)

_Table 4: Purity and external contracts._

| Annotation   | Meaning                                                                                                                                                                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `//@ pure`   | Force pure classification so the function is callable from other functions' specs. If the body cannot be auto-converted, Dafny emits `function by method` with an **empty spec body that is a parse error until you hand-write it in the `.dfy`** (regen preserves it). Lean rejects non-convertible bodies. |
| `//@ extern` | Body-less axiom: signature plus any `requires`/`ensures`, body skipped. Emits `function {:axiom}`. Deterministic and extensional (`f(x) == f(x)` holds — unlike havoc). Dotted form `//@ extern fs.readFileSync` axiomatizes a library call; pair with a body-less `declare function` carrying the contract. |

### Statement-level annotations (before any statement)

_Table 5: Statements affecting the verification model._

| Annotation                                | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `//@ ghost let x = e` / `//@ ghost x = e` | Proof-only variable declaration / reassignment. Optional type: `//@ ghost let x: T = e`. Init supports `new Set()`, `new Map()`, and spec expressions.                                                                                                                                                                                                                                                                                         |
| `//@ assert E`                            | Assertion (proof nudge).                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `//@ assume E`                            | Trusted assumption — Dafny only. Do not use to silence failures. A constraint after `havoc` still needs evidence or an explicitly conditional claim.                                                                                                                                                                                                                                                                                           |
| `//@ skip`                                | Omit the next statement from the model (side-effect-only code).                                                                                                                                                                                                                                                                                                                                                                                |
| `//@ havoc`                               | Before a `let`/`const` or plain assignment: discard the RHS, give the target an arbitrary value of its declared type (Dafny only). Variants: `//@ havoc <name>` havocs only calls to that function inside the expression; `//@ havoc : T` types the havoc (`//@ havoc : Edge \| undefined` produces an Option); destructuring havocs each binding. Only plain `x = e` is havoc-able. Functions containing havoc become impure Dafny `method`s. |
| `//@ declare-type N { f: T, ... }`        | Declare a record type when imports cannot resolve, or shadow a real type (e.g. replace a function-valued field with plain data so the real function stays the proof target). Alias form: `//@ declare-type Ruleset = Rule[]`. Dotted references resolve by last segment.                                                                                                                                                                       |

### Autohavoc

File-level or per-function (next to `//@ verify`), Dafny only. Abstracts
unmodellable expressions to nondeterminism so the proof rests on retained
control flow plus declared contracts. Havoc over-approximates represented
values without adding assumptions; it can introduce spurious failures. It does
not establish behaviour that the model omits. Calls with a `requires` (a
_sink_) are retained so their preconditions are checked; discarded calls are
reported. Review that report and all relevant sinks. An uncontracted dangerous
call can disappear from the claim.

## Spec expression language

A TypeScript-expression subset with extensions. Precedence from loosest: `<==>`
(iff), `==>` (implication, right-associative), `||`, `&&`, comparisons (`===`,
`!==`, `<`, `<=`, `>`, `>=`, `in`), arithmetic (`+ - * / %`), unary (`!`, `-`).

- `\result` — the return value; only in `ensures`.
- `forall(k, P)` / `exists(k, P)` — quantifiers. Optional explicit
  type: `forall(k: nat, ...)`, `forall(x: MyType, ...)`. Untyped binders are
  inferred from collection usage (`m.has(k)`, `arr.includes(k)`) and default to
  `int`.
- `perm(a, b)` — arrays equal as multisets (permutation). Spec-only,
  Dafny only. The canonical tool for order-independence theorems.
- `old(...)` — **not yet supported** in TS annotations. For mutating
  class methods, `this.field` in `ensures` means the _post_-state; hand-write
  `old(this.field)` clauses in the `.dfy`.
- `x in coll` — membership for sets, sequences, and map keys.
- Top-level `&&` in `requires`/`ensures`/`invariant` is split into
  separate clauses; `(A && B) ==> C` emits curried `A ==> B ==> C`.

Most everyday string, array, map, set, and `Math` operations are modelled:
`s.startsWith/endsWith/includes/indexOf/slice/trim/split` (split requires a
non-empty separator),
`arr.map/filter/every/some/ includes/indexOf/findIndex/flat/join/sort/concat`,
spreads (`[...a, x]`), `m.get/set/has/delete/size`, `s.has/add/delete/size`,
`Math.abs/min/max/floor/ceil`, `Math.max(...arr)` (requires non-empty), and
template literals. `arr.sort(cmp)` is axiomatized as a sorted permutation and
requires `cmp` to be a total preorder.

## Supported TypeScript fragment

- **Types**: `number` → `int` (or `nat` via `//@ type`), `bigint` →
  `int`, `boolean`, `string`, `T[]` → `seq`, `Map`/`Record` → `map`, `Set` →
  `set`, `T | undefined` and `T | null` → `Option`, tuples → `seq`, interfaces
  and object types → datatypes, discriminated unions → `datatype`/`inductive`,
  string-literal unions → enum-like (members must be valid identifiers:
  `"Add"`, not `"+"`). `unknown` maps to `int` — avoid it.
- **Statements**: `let`/`const`, assignment (including `arr[i] = v`,
  compound assigns, `++`/`--`), `if`/`else`, `while`, C-style `for`, `for-of`
  (desugared to an indexed loop with an automatic bound invariant), `break`,
  `return`, `switch` on discriminants (no fall-through), `throw new Error(...)`
  → `assert false`.
- **Narrowing**: `v !== undefined`, truthiness, `&&`/`||`, `kind ===`
  discriminants, `'field' in x`, early-return guards, optional chaining, `??`.
  Narrowing patterns fire only on pure access paths (`x`, `a.b.c`) — bind
  method-call results to a variable first.
- **Classes**: Dafny only; `//@ backend dafny`. `modifies this` /
  `reads this` clauses are not generated — add them in the `.dfy`.
- **Excluded**: `await` (an `async` function with no `await` is fine;
  `Promise<T>` unwraps to `T`), `this`-dispatch and inheritance, closures over
  mutable state, `any`, `eval`, dynamic property access, regex, `JSON.parse`,
  I/O, crypto (handle the last group via `extern`/`havoc`/`autohavoc`).
  Statement-block lambdas that cannot flatten to an expression are rejected.

## Purity

A function is auto-classified pure when its body has no loops, no mutable
`let`, and calls only pure functions. Pure functions emit as Dafny `function`s
/ Lean `Pure` namespace `def`s and are the only functions callable from specs.
On the Lean backend, pure defs are **total** — `requires` clauses are dropped
from the `Pure` def, so they must accept any input (they get called from
runtime checks).

## Gotchas

1. **`number` is a mathematical integer**; non-integer literals become
   `real`. IEEE 754 behaviour and 2^53 overflow are out of scope.
2. **Map vs Record at runtime**: both model as `map`, but a value
   built with `new Map()` and returned as a `Record` verifies yet fails at
   runtime — wrap with `Object.fromEntries(result)` (an identity in the model,
   a real conversion at runtime).
3. **`return` inside a loop** works on Dafny but not on Lean —
   restructure to `break` + result variable + `//@ done_with`.
4. **Short-circuit is lost when method calls are lifted** out of
   `&&`/`||`: both sides execute in the model.
5. **Class array-field mutation**: after `this.arr[i] = v`, an
   `ensures this.arr[i] == v` needs a hand-added
   `ensures |this.arr| == old(|this.arr|)` in the `.dfy`.
6. **Uninitialized `let x: T;`** gets a type-appropriate default for
   collections/options/primitives; other types will not compile — initialize,
   or annotate `T | undefined`.
7. **Cross-file calls are automatically axiomatized**: callees in
   other files emit as `function {:axiom}` carrying their source `requires`/
   `ensures`. Their bodies are _not_ verified from this file — verify them in
   their own file if they matter.
8. **Bitwise operators** are arithmetic encodings with literal RHS
   only (`x >> 32n` → division, `x & mask` only when `mask + 1` is a power of
   two). Dafny only.

## Connect model assumptions to runtime

For each material abstraction, identify the production operation, the relation
to the model, and the evidence that supports it. A source path or hash detects
drift; it does not establish semantic equivalence. Put the explanation in the
existing proof comment or PR rather than creating another mandatory document.

- **Numeric values:** establish representability of intermediate results as
  well as inputs. `Number.isSafeInteger` on arguments alone cannot prevent a
  product or sum from losing precision. Prove appropriate bounds, use suitable
  `bigint` logic, or state that the claim covers mathematical arithmetic only.
  Exercise safe-integer thresholds, signed division/remainder and rejected
  fractions, `NaN` and infinities at the real boundary where relevant.
- **Runtime representation:** a type assertion does not convert a `Map` to a
  `Record`. Check the actual return shape and `Object.fromEntries` boundary.
  Explain which behaviour a `declare-type` shadow preserves and what it omits.
- **External calls:** verify relevant callee bodies in their own accepted
  targets, including transitive assumptions, or keep the dependency
  conditional. In 0.5.22 externs are deterministic. Clocks, randomness and
  changing external state cannot inherit that guarantee merely because their
  explicit arguments match. Use a justified per-call nondeterministic
  abstraction where suitable; newer impure-extern facilities require a version
  change.
- **Control flow and side effects:** inspect lifted calls and skipped code.
  A result-value abstraction alone does not represent omitted state changes,
  exceptions or concurrency. Verify the retained control-flow claim and test
  the actual conditional calls through the production wrapper.

Use focused differential/property tests against the real compiled or deployed
entry point when a semantic boundary matters. Express the oracle independently
and cover the relevant boundary classes; these are sampled bridge tests, not a
proof of compiler correctness or refinement over the entire domain.

## Sources

The pinned [specification][spec] and [number-model rationale][design] define
the semantics above. The [HACL* maintainer account][hacl] motivates independent
specification review and tests of wrappers; the
[Lean native-evaluation disclosure][native] illustrates disagreement between
logical and compiled operations across an additional trusted boundary.

[spec]: https://github.com/midspiral/LemmaScript/blob/46ba07fb624d329374b4fc4219428d8a19226daa/SPEC.md
[design]: https://github.com/midspiral/LemmaScript/blob/46ba07fb624d329374b4fc4219428d8a19226daa/DESIGN.md
[hacl]: https://pereq.eu/blog/strengths-and-limitations/
[native]: https://blog.trailofbits.com/2026/09/09/a-proof-of-fermats-last-theorem-that-fits-the-margin/
