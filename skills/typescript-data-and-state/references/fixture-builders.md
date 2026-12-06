# Deterministic fixture builders

## Contents

- [Separate policy from composition](#separate-policy-from-composition)
- [Make failure atomic](#make-failure-atomic)
- [Define identity and ownership](#define-identity-and-ownership)
- [Close the determinism boundary](#close-the-determinism-boundary)
- [Match evidence to the contract](#match-evidence-to-the-contract)

## Separate policy from composition

Treat a scenario builder as a domain API. A row-by-row schema parser cannot
establish repository ownership, membership backlinks, parent existence or a
shared sequence across multiple tables. Put those rules in small planners and
keep the callback composer responsible for sequencing and committing results.

A pure planner receives data and policy state and returns proposed rows,
updated policy state and a handle, or violations. An injected mutable clock or
counter still changes state. Either model that transition explicitly, or
identify a transaction owner that snapshots and commits it. Dependency
injection alone does not make a planner pure.

Write policies for exact allocation rather than just uniqueness. For a shared
issue/pull-request sequence, an automatic number may be `max(used) + 1`, while
an explicit unused number is returned unchanged. State gap handling, empty
input, duplicates, exhaustion and the applicable numeric range. Validate every
used value as well as the requested value before entering an integer-model
proof kernel. Never assume the TypeScript `number` type excludes fractions,
non-finite values or imprecise integers.

Keep deterministic Git-like identifiers distinct from numeric sequences and
clock ticks. Deriving a digest from canonical coordinates can make an identity
independent of unrelated insertions; sequential IDs remain order-dependent. Do
not describe a fixture digest as a security guarantee.

## Make failure atomic

Specify what happens when a callback catches an invalid operation and
continues. A rejected call must not leave partial rows, consume a number, or
advance the clock accidentally. Compute and validate the proposed change before
committing both entity and policy state; otherwise provide a tested rollback
boundary. If consumption on failure is intentional, document and test it
explicitly.

Make the scenario lifecycle explicit: open, committed or failed. Reject use
after completion and reject asynchronous callbacks if the API promises a
synchronous transaction. Test captured composers and deferred calls. Validate
all required references before publishing a handle or immutable result.

## Define identity and ownership

Branded handles prevent accidental type mixing, not forgery or stale
references. Resolve their coordinates against the current scenario at runtime.
State whether equal coordinates from another scenario are accepted or whether
handles also carry a checked scenario identity. Object identity alone is not a
portable entity key.

Normalize coordinates before allocating handles. Keep the canonical-key policy
identical in duplicate detection, relations and lookup. Inspect parsed and
indexed state as well as raw tables; an aggregate transform can create missing
relations or change coordinates. Follow
[schema contracts](../../typescript-boundaries-and-validation/references/schema-contracts.md)
for normalization, nested attributes and input/output distinctions.

Return state in the representation the next consumer expects. If it expects raw
schema input, validate a copy and retain that shape; still check that the
parsed copy preserves the promised relations. Do not pass parsed output back as
input merely because a structural type assertion permits it.

Own retained mutable values. Copy accepted nested input or use another explicit
ownership policy before finalizing the result. Freeze at the necessary depth
when immutability is a public promise. Test mutation through the original input
object and through returned handles; `Readonly` alone has no runtime effect.

## Close the determinism boundary

Inventory all sources of nondeterminism through the actual seed path:

- Defaults and transforms in leaf and aggregate schemas.
- Implicit related rows, such as installations or membership entries.
- Wall clocks, random generators, Faker and module-global counters.
- Functions captured before a test installs a spy.
- Caller-provided values and callbacks, and mutable aliases retained from them.

Provide explicit values for every implicit random or time-dependent field, not
just an explicit enclosing row. An installation with a missing update timestamp
can still invoke a default or transform. Keep account and entity counter policy
scenario-local. State that reproducibility assumes deterministic supplied
inputs and the same operation sequence; it cannot constrain arbitrary callback
code.

Build twice in the same process, then compare raw, parsed and converted
results. Also interleave an unrelated scenario and test the documented ordering
policy. Spies on prohibited randomness should include a deliberate randomized
fixture that triggers them. A function captured before spying needs a different
control, such as requiring the relevant value explicitly and testing that
requirement.

## Match evidence to the contract

Retain independent checks at different boundaries:

- Named regressions for known defects and error codes.
- Generated valid command histories, plus malformed requests and deliberate
  state corruption, checked against an independently expressed model.
- An integrity query and a production parse/convert/key-lookup oracle. Compare
  identities and related values, not only successful parsing or table lengths.
- Type tests and runtime rejection for extension fields and invalid handles.
- Real HTTP/GraphQL scenarios and a packed-package consumer when these form
  the public entry point. A source-only import cannot validate published types.
- Proofs of tractable semantic kernels, including normalization and exact
  allocation, with the production domain and assumptions made explicit.

A proof of a normalizer does not prove that every adapter calls it, and a proof
of an allocator does not establish rollback of a partially committed scenario.
Use integration evidence for those connections. Keep actor identity separate
from authorization; coherent authors and request headers do not establish a
permission model. Do not add authorization, backing records or store mutation
APIs simply to make a fixture example convenient.

Use [typescript-verification](../../typescript-verification/SKILL.md) to choose
complementary evidence, and [LemmaScript](../../lemmascript/SKILL.md) for the
pure kernels. Small consequential invariants are good proof candidates; tool
unfamiliarity is not evidence of infeasibility.
