# Model-based testing and race-condition detection

All examples assume fast-check 4.x and `import fc from "fast-check"`.

## Contents

- [Commands](#commands)
- [Worked example](#worked-example)
- [Replaying failures](#replaying-command-failures)
- [Race-condition detection](#race-condition-detection-with-the-scheduler)
- [Model design guidance](#model-design-guidance)
- [Sources](#sources)

## Commands

A command couples a precondition with an action. It implements
`fc.Command<Model, Real>` (sync) or `fc.AsyncCommand<Model, Real>`:

- `check(m: Readonly<Model>): boolean` — may this operation run in the
  current model state?
- Synchronous commands implement `Command.run(m: Model, r: Real): void`;
  asynchronous commands implement
  `AsyncCommand.run(m: Model, r: Real): Promise<void>`. Both apply the
  operation to the real system *and* the model; throw (or fail an assertion) on
  any inconsistency between the two.
- `toString(): string` — how the command appears in the failure
  report. Capture runtime-resolved parameters into fields inside `run` so the
  report shows what actually happened (e.g. the resolved track name, not the
  raw modulo index).

The model must be a *simplified* abstraction that retains the claimed
observations. Length alone checks counting, not returned values or ordering.
Use a plain array for a stack's values or a `Map` for key-value behaviour. Do
not copy the system's algorithm into the oracle.

## Worked example

```typescript
class List {
  data: number[] = [];
  push = (v: number) => this.data.push(v);
  pop = () => this.data.pop();
  size = () => this.data.length;
}

type Model = { values: number[] };

function assertSize(m: Model, r: List): void {
  expect(r.size()).toBe(m.values.length);
}

class PushCommand implements fc.Command<Model, List> {
  constructor(readonly value: number) {}
  check = () => true;
  run(m: Model, r: List): void {
    r.push(this.value);
    m.values = [...m.values, this.value];
    assertSize(m, r);
  }
  toString = () => `push(${this.value})`;
}

class PopCommand implements fc.Command<Model, List> {
  // Empty pop is a specified operation: it returns undefined.
  check = () => true;
  run(m: Model, r: List): void {
    const expected = m.values.at(-1);
    expect(r.pop()).toBe(expected);
    m.values = m.values.slice(0, -1);
    assertSize(m, r);
  }
  toString = () => "pop";
}

class SizeCommand implements fc.Command<Model, List> {
  check = () => true;
  run(m: Model, r: List): void {
    assertSize(m, r);
  }
  toString = () => "size";
}

const allCommands = [
  fc.integer().map((v) => new PushCommand(v)),
  fc.constant(new PopCommand()),
  fc.constant(new SizeCommand()),
];

test("List preserves stack values, order and empty-pop behaviour", () => {
  fc.assert(
    fc.property(fc.commands(allCommands, { size: "+1" }), (cmds) => {
      const setup = () => ({ model: { values: [] }, real: new List() });
      fc.modelRun(setup, cmds);
    }),
  );
});
```

Validate this property against a mutant that removes an item but always returns
`0`, and another that returns the oldest item. A size-only property would miss
both. Run the explicit histories `push(7), pop` and `push(1), push(2), pop` as
small regression controls. A semantic mismatch must cause the failure; a
compile error or test timeout does not validate the oracle.

`fc.commands` is not merely `fc.array(fc.oneof(...))`: it shrinks by keeping
only the commands that actually *executed* (those whose `check` passed), which
makes failing scenarios collapse quickly.

Runners:

- `fc.modelRun(setup, cmds)` — synchronous commands only.
- `fc.asyncModelRun(setup, cmds)` — `AsyncCommand`s inside
  `fc.asyncProperty`.
- `fc.scheduledModelRun(scheduler, setup, cmds)` — async commands with
  adversarial interleaving; combine with `fc.scheduler()` below.

## Replaying command failures

Command-based properties need one extra handle beyond `{ seed, path }`: the
failure report prints a `replayPath` encoding which commands really executed.
Replay by pinning all three:

```typescript
fc.assert(
  fc.property(
    fc.commands(allCommands, { replayPath: "AAAAABAAE:VF" }),
    checkEverythingIsOk,
  ),
  { seed: 670108017, path: "96:5", endOnFailure: true },
);
```

Remove the pins after the fix and promote the shrunk command sequence to a
named regression test that constructs it explicitly.

## Race-condition detection with the scheduler

`fc.scheduler()` generates a scheduler `s` whose job is to reorder the async
work supplied to it, exploring interleavings that the happy-path event loop
never produces.

```typescript
test("queue loses no items under concurrent producers", async () => {
  await fc.assert(
    fc.asyncProperty(fc.scheduler(), async (s) => {
      const q = new AsyncQueue<number>();
      const stop = new AbortController();
      let failure: unknown;
      let hasFailed = false;

      // Control producer starts; put must check and observe `stop.signal`.
      const producers = [
        s.schedule(Promise.resolve("a")).then(() => q.put(1, stop.signal)),
        s.schedule(Promise.resolve("b")).then(() => q.put(2, stop.signal)),
      ].map((producer) =>
        producer.catch((error: unknown) => {
          if (!hasFailed) {
            hasFailed = true;
            failure = error;
            stop.abort(error);
          }
          throw error;
        }),
      );

      // Bound the property's wait: a stalled producer must not hang it.
      // The deadline is an escape hatch, not a timing assertion.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<"deadline">((resolve) => {
        timer = setTimeout(() => resolve("deadline"), 1_000);
      });

      try {
        const outcome = await s.waitFor(
          Promise.race([Promise.allSettled(producers), deadline]),
        );

        // Preserve a rejection even when its sibling never settles.
        if (hasFailed) throw failure;
        if (outcome === "deadline") {
          stop.abort(new Error("producer deadline exceeded"));
          throw new Error("producers did not settle before the deadline");
        }
        for (const result of outcome) {
          if (result.status === "rejected") throw result.reason;
        }
      } finally {
        clearTimeout(timer);
      }

      // Producer order is adversarial, so assert that no item is lost.
      expect(q.drain().sort((a, b) => a - b)).toEqual([1, 2]);
    }),
  );
});
```

This example assumes `AsyncQueue.put` returns a promise for the complete
operation, accepts an `AbortSignal`, checks it when the operation starts, and
observes it while it waits. The first failure aborts the sibling, and the local
deadline bounds how long the property waits; neither guarantees that a producer
has settled when the property returns. Abort requests cancellation, and
cancellation-aware work may still take time to observe it. Work that ignores
cancellation can continue after the property fails, so isolate it from later
runs or await and clean it up in the suite. The deadline is an escape hatch,
not a timing assertion: choose it well above normal completion. The property
still reports a known rejection or the deadline instead of hanging, and
`waitFor` cannot bound work it does not control. `Promise.allSettled` keeps the
scheduler driving until both producers settle or the deadline wins, and
rethrowing the rejection preserves failure reporting. This still does not
control the queue's internal interleavings. Identify which boundaries need
scheduler-controlled seams. Scheduling an already-running promise controls when
its result becomes available, not every mutation or external I/O inside it.
Detached internal work needs its own completion contract.

Waiting primitives (4.2+):

- `s.waitNext(n)` — release exactly `n` scheduled tasks.
- `s.waitIdle()` — recursively drain scheduled and reachable tasks, including
  follow-up tasks scheduled by those tasks. It does not establish completion of
  uncontrolled I/O or external event sources.
- `s.waitFor(promise)` — run scheduled tasks until the given promise
  settles, even if some of its dependencies are scheduled late; use it for a
  particular or otherwise uncontrolled completion condition.

`waitOne` and `waitAll` are deprecated. In 4.x, a task scheduled *after*
`waitAll` began its final drain stays pending — tasks created behind
intermediate `await`s are not picked up as they sometimes were in 3.x. Use
`s.waitIdle()` for recursive draining or `s.waitFor(finalPromise)` for a
particular or otherwise uncontrolled completion condition.

Other scheduler helpers:

- `s.scheduleFunction(f)` — wrap an async function so each *call*
  resolves under scheduler control (ideal for mocked I/O clients).
- `s.scheduleSequence([...])` — impose a partial order on a sequence
  of steps while the scheduler interleaves everything else around it.

## Model design guidance

- Keep the model piecewise-trivial: counters, plain arrays, `Map`s.
  Preserve every observation needed by the claim, and validate the model too.
- Check required invariants after each mutating command, as above. A generated
  history need not include a read-only command after every mutation. Keep read
  commands to test the public observation methods themselves.
- Constrain command generation with `check`, not by filtering the
  command arbitrary — `fc.commands` already knows how to skip and shrink
  unexecuted commands.
- Skipping a command with `check` does not test public rejection behaviour.
  Include commands for invalid requests or empty states when the API defines
  their outcomes. For relevant systems, include duplicates, retries, partial
  completion and crash/recovery sequences. Observe safety and progress
  separately; a state invariant alone does not establish liveness.
- When a command's effect depends on system state (e.g. "select item
  at position p mod length"), resolve and record the concrete effect inside
  `run` so `toString` reports it.
- Model-based tests sample sequences; they do not prove invariant
  preservation. For load-bearing state machines, mirror the invariant as a
  LemmaScript `//@ ensures` and keep the command suite as the fast regression
  net.

## Sources

The [scheduler documentation][scheduler] describes controlled resolution and
the limits of `waitIdle`; use the installed 4.x API rather than adopting a
newer preview implicitly. The [Raft investigation][raft] illustrates how
implementation concurrency can violate assumptions in a protocol model. It does
not establish that the affected Go implementation itself had been proved. The
[Notional analysis][notional] motivates testing whether the property rejects
the relevant bad state, rather than merely accepting good executions.

[scheduler]: https://fast-check.dev/docs/advanced/race-conditions/
[raft]: https://antithesis.com/blog/2026/finding-bugs-in-raft-implementations/
[notional]: https://www.certora.com/blog/post-mortem-analysis-of-the-notional-finance-vulnerability
