# Arbitraries: composition and the filtering-trap fix

All examples assume fast-check 4.x and `import fc from "fast-check"`.

## Contents

- [Everyday arbitraries](#everyday-arbitraries)
- [Composition](#composition)
- [The filtering trap](#the-filtering-trap-before-and-after)
- [Audit the input domain](#audit-the-input-domain)
- [Configuration and completed runs](#global-and-per-test-configuration)
- [Sources](#sources)

## Everyday arbitraries

_Table 1: Arbitraries and their input domains._

| Need                     | Arbitrary                                                    |
| ------------------------ | ------------------------------------------------------------ |
| Integers                 | `fc.integer({ min, max })`, `fc.nat({ max })`                |
| Floats/doubles           | `fc.float(...)`, `fc.double()`                               |
| BigInts                  | `fc.bigInt({ min, max })`                                    |
| Strings                  | `fc.string({ minLength, maxLength, unit })`                  |
| Unicode scalar strings   | `fc.string({ unit: "binary" })` (excludes lone surrogates)   |
| ASCII strings            | `fc.string({ unit: "binary-ascii" })`                        |
| Grapheme-aware strings   | `fc.string({ unit: "grapheme" })`                            |
| Booleans                 | `fc.boolean()`                                               |
| Dates                    | `fc.date()` (includes Invalid Date in 4.x)                   |
| Arrays                   | `fc.array(arb, { minLength, maxLength })`                    |
| Non-empty arrays         | `fc.array(arb, { minLength: 1 })`                            |
| Unique arrays            | `fc.uniqueArray(arb, { selector })`                          |
| Tuples                   | `fc.tuple(arbA, arbB)`                                       |
| Objects with known shape | `fc.record({ a: arbA, b: arbB })`                            |
| Optional keys            | `fc.record(model, { requiredKeys: [] })`                     |
| Dictionaries             | `fc.dictionary(keyArb, valueArb)`                            |
| One of several shapes    | `fc.oneof(arbA, arbB)` (weighted variant available)          |
| Fixed alternatives       | `fc.constant(v)`, `fc.constantFrom(a, b, c)`                 |
| JSON                     | `fc.json()`, `fc.jsonValue()`                                |
| Mixed values             | `fc.anything()` (its defaults are not every JS value)        |
| Sub-sequences            | `fc.subarray(items)`, `fc.shuffledSubarray(items)`           |
| Functions                | `fc.func(outArb)`, `fc.compareFunc()`                        |
| IP/UUID/email/URL        | `fc.ipV4()`, `fc.uuid()`, `fc.emailAddress()`, `fc.webUrl()` |

In 4.x, `fc.constant("a")` infers `Arbitrary<"a">` and
`fc.constantFrom("a", "b")` infers `Arbitrary<"a" | "b">`; widen explicitly
(`fc.constant<string>("a")`) when the literal type is unwanted.

`noNaN: true` and `noInvalidDate: true` deliberately exclude inputs. Use them
when the contract excludes those values, and test public rejection separately.
`fc.anything()` does not include symbols or null-prototype objects by default.
Request `{ withNullPrototype: true }` and explicit symbol cases when needed;
other options also control dates, maps, sets, BigInts and sparse arrays.

For a boundary that accepts arbitrary JavaScript strings, generate UTF-16 code
units, including lone surrogates:

```typescript
const jsString = fc.string({
  unit: fc.integer({ min: 0, max: 0xffff }).map((n) => String.fromCharCode(n)),
});
```

Retain explicit `"\ud800"` and `"\udfff"` regressions where relevant. With this
arbitrary, length limits count UTF-16 code units. With `unit: "binary"`, they
count Unicode scalar values; an astral value occupies two JavaScript code units.

## Composition

### map — derive a valid value from a simpler seed

```typescript
// Even integers, without filtering
const even = fc.integer({ min: -500_000, max: 500_000 }).map((n) => n * 2);

// ISO date strings that always parse
const isoDate = fc
  .tuple(
    fc.integer({ min: 0, max: 9999 }),
    fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 1, max: 28 }),
  )
  .map(
    ([y, m, d]) =>
      `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
  );
```

Pass a second _unmapper_ argument to `map` when the arbitrary must also shrink
values injected via examples: `arb.map(mapper, unmapper)`.

### chain — let one draw shape the next

```typescript
// An array plus a valid index into it
const arrayWithIndex = fc
  .array(fc.integer(), { minLength: 1 })
  .chain((arr) =>
    fc.tuple(fc.constant(arr), fc.nat({ max: arr.length - 1 })),
  );
```

`chain` weakens shrinking across the boundary (the second draw is regenerated
when the first shrinks), so prefer `map` over `chain` whenever the dependency
can be expressed as a pure transformation.

### record + map — domain builders

```typescript
interface Order {
  id: string;
  lines: Array<{ sku: string; qty: number }>;
  total: number;
}

const orderArb: fc.Arbitrary<Order> = fc
  .record({
    id: fc.uuid(),
    lines: fc.array(
      fc.record({
        sku: fc.string({ minLength: 1, maxLength: 12 }),
        qty: fc.integer({ min: 1, max: 999 }),
      }),
      { minLength: 1, maxLength: 20 },
    ),
  })
  .map(({ id, lines }) => ({
    id,
    lines,
    // Derive the invariant instead of asserting it later
    total: lines.reduce((s, l) => s + l.qty, 0),
  }));
```

### letrec — recursive structures

```typescript
const { tree } = fc.letrec((tie) => ({
  tree: fc.oneof(
    { depthSize: "small" },
    tie("leaf"),
    fc.record({ left: tie("tree"), right: tie("tree") }),
  ),
  leaf: fc.integer(),
}));
```

Always pass a depth control (`depthSize` or `maxDepth`) on the recursive
`oneof`, or generation may blow the stack.

## The filtering trap: before and after

Rejection sampling (`.filter`, `fc.pre`) wastes the run budget and starves the
shrinker. Construct validity instead.

```typescript
// Both versions cover even values in [-1_000_000, 1_000_000].
// BAD: ~50% rejection, shrinker fights the filter
const evenBad = fc
  .integer({ min: -1_000_000, max: 1_000_000 })
  .filter((n) => n % 2 === 0);

// GOOD: every draw valid, shrinks cleanly
const evenGood = fc.integer({ min: -500_000, max: 500_000 }).map((n) => n * 2);

// Both versions cover 0 <= a < b <= bound.
const bound = 1_000_000;
// BAD: rejects at least half of all pairs
const orderedBad = fc
  .tuple(fc.nat({ max: bound }), fc.nat({ max: bound }))
  .filter(([a, b]) => a < b);

// GOOD: any valid (a, b) has a preimage (a, b - 1).
const orderedGood = fc
  .tuple(fc.nat({ max: bound - 1 }), fc.nat({ max: bound - 1 }))
  .map(([b, a]) => [Math.min(a, b), Math.max(a, b) + 1] as const);
```

A thin filter that rejects rarely (say, excluding one sentinel value) is fine;
a filter that rejects a constant fraction of the space is the trap.

## Audit the input domain

State bounds and exclusions before optimizing generation. The examples above
choose explicit application bounds; they do not preserve the unrestricted
default `integer` or `nat` domain. A construction must admit every intended
input class, even if it changes their frequencies or shrink order.

List the classes relevant to the claim: empty and maximal inputs, threshold
neighbours, duplicates, invalid encodings, nonfinite values and rejected
inputs. Use explicit examples for critical boundaries as well as generated
cases. Witnesses show that a class is admitted; inspect the construction to
establish the rest of its domain. A valid-only core generator needs a separate
property for the public wrapper's invalid-input behaviour.

Review the oracle independently. A codec and its inverse can share a defect,
and a constant function can be idempotent. Add independent examples or semantic
properties, then confirm that a relevant wrong implementation fails for the
intended reason. Constructing a valid `Order` above does not test the product's
total calculation; call the actual operation and observe its result.

## Global and per-test configuration

```typescript
// Once, in test setup
fc.configureGlobal({ numRuns: 200 });

// Per property
fc.assert(fc.property(arb, predicate), {
  numRuns: 1000,
  seed: 42,          // reproduce a specific run
  path: "25:2:0",    // jump straight to a counter-example
  endOnFailure: true,
  verbose: 2,        // show the full shrink trail
});
```

Failure reports print `{ seed, path }`; pin them to replay, then remove the pin
once fixed and add the shrunk input as a named unit test.

### Failures, interruption and completion

Prefer `fc.assert` in tests. In 4.x, `fc.check` returns property failures in
`RunDetails`; ignoring `failed` ignores that verdict. Setup and plugin failures
can still throw. A custom `reporter` or `asyncReporter` replaces the default
failure reporter and must throw or reject on failure.

For an ordinary unpinned acceptance run, require the intended successful-run
budget and no unresolved interruption. A time-boxed exploration run can stop
early, but report its completed samples and interruption rather than claiming
the requested budget ran. Shrink-path replay is a different operation; it need
not execute the original `numRuns` count.

In the 4.10.2 baseline, configure the time-limit plugin to reject its own
interruption:

```typescript
fc.assert(fc.property(arb, predicate), {
  numRuns: 1000,
  plugins: [fc.interruptAfterTimeLimit(5000, { failOnInterrupt: true })],
});
```

Earlier 4.x releases use `interruptAfterTimeLimit` with
`markInterruptAsFailure: true` in the runner options. Check the installed API.
The plugin's option is not a guarantee about every other interruption source,
and a custom reporter can still swallow its failure. Preserve thrown errors and
inspect failure/completion when consuming run details directly. Timeouts stop
waiting, not the underlying operation; isolate or clean up work that can
continue. A synchronous blocking predicate also needs process/worker isolation
if termination is required.

## Sources

The examples retain the 4.10.2 baseline; current web documentation can describe
a newer major. See the tagged [integer][integer] and [natural][natural]
generators, [string units][strings], [mixed-value defaults][objects],
[runner][runner], [configuration][parameters] and [interruption plugin][timer].
The [Notional postmortem][notional] illustrates why a property must reject the
bad state; the [Silo postmortem][silo] illustrates the risk of excluding an
input production can reach. These lessons motivate the domain and sensitivity
checks; they are not claims that fast-check proves all generated-domain inputs.

[integer]: https://github.com/dubzzz/fast-check/blob/c77afa8277a67250d798c52e61343b8ed5fd268b/packages/fast-check/src/arbitrary/integer.ts
[natural]: https://github.com/dubzzz/fast-check/blob/c77afa8277a67250d798c52e61343b8ed5fd268b/packages/fast-check/src/arbitrary/nat.ts
[strings]: https://github.com/dubzzz/fast-check/blob/c77afa8277a67250d798c52e61343b8ed5fd268b/packages/fast-check/src/arbitrary/string.ts
[objects]: https://github.com/dubzzz/fast-check/blob/c77afa8277a67250d798c52e61343b8ed5fd268b/packages/fast-check/src/arbitrary/_internals/helpers/QualifiedObjectConstraints.ts
[runner]: https://github.com/dubzzz/fast-check/blob/c77afa8277a67250d798c52e61343b8ed5fd268b/packages/fast-check/src/check/runner/Runner.ts
[parameters]: https://github.com/dubzzz/fast-check/blob/c77afa8277a67250d798c52e61343b8ed5fd268b/packages/fast-check/src/check/runner/configuration/Parameters.ts
[timer]: https://github.com/dubzzz/fast-check/blob/c77afa8277a67250d798c52e61343b8ed5fd268b/packages/fast-check/src/check/plugin/InterruptAfterTimeLimitPlugin.ts
[notional]: https://www.certora.com/blog/post-mortem-analysis-of-the-notional-finance-vulnerability
[silo]: https://medium.com/certora/silo-finance-post-mortem-3b690fffeb08
