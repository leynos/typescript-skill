# Schema contracts across transformations

## Contents

- [Reconcile the actual dependency](#reconcile-the-actual-dependency)
- [Name each representation](#name-each-representation)
- [Specify normalization laws](#specify-normalization-laws)
- [Protect builder-owned fields](#protect-builder-owned-fields)
- [Exercise the boundary](#exercise-the-boundary)
- [Sources](#sources)

## Reconcile the actual dependency

Read the target revision's manifest, lockfile, imports and schema code before
using a plan's library inventory. Record the revision and resolved versions.
After a rebase or dependency migration, reconcile constraints, examples,
assumptions, error handling, test commands, proof statements and acceptance
criteria together. Mark historical observations as superseded; do not leave
conflicting instructions for the implementor to arbitrate.

For a repository already on Zod 4, preserve its migration. An old inventory or
Zod 3-only constraint is not a reason to downgrade. Follow the installed minor
release's public APIs rather than assuming every deprecated method is absent.
The [Zod deep dive](../../zod4-typescript/SKILL.md) owns API details.

Check default and transformation order explicitly:

- `.default(value)` supplies an output value and short-circuits parsing for an
  undefined input. The default need not pass through the preceding transform.
- `.prefault(value)` supplies an input value which still traverses validation
  and transformations. Choose it when that processing is required.
- Optional properties can acquire defaults. Omission, explicit `undefined`
  and `null` need separate acceptance cases where their meanings differ.
- Nested transforms, defaults and `.catch()` fallbacks can change identity,
  insert relations, call randomness or hide invalid input. Inventory those
  effects through the complete aggregate parse, not only the leaf schemas.

## Name each representation

Distinguish `z.input<typeof Schema>`, `z.output<typeof Schema>`, the domain
model and the indexed store. `z.infer` names the output; it does not describe
what an input-shaped fixture API accepts. A type assertion is not a conversion.

Validate the promised properties at the stage where consumers observe them.
Successful parsing proves the schema accepted the row; it does not establish
cross-table references, uniqueness after normalization, or correct store keys.
For a pipeline `input -> parse -> convert -> index`, check relationships in the
resulting representation, or establish a preservation property and exercise it
through production parsing and lookup helpers with an independent oracle.

Do not require `parse(parse(x)) == parse(x)` for every schema. A transform from
an ISO string to `Date` can intentionally have different input/output domains.
Require idempotence only when reparsing outputs is part of the contract; state
the admitted domain. Otherwise keep input and output types separate and test
the intended codec round trip or one-way conversion.

## Specify normalization laws

Write the domain and intended equivalence relation before the implementation.
Keep these separate obligations:

- **Validity:** every successful result satisfies the canonical grammar.
- **Idempotence:** normalizing an accepted canonical result changes nothing.
- **Identity preservation:** distinct semantic identities stay distinct; any
  collapse follows an explicitly intended equivalence relation.
- **Lookup agreement:** writers and all readers produce the same key for the
  same identity, including different protocol representations.
- **Failure characterization:** rejected cases match the documented policy.

A constant function is idempotent and destroys every identity. A proof of
idempotence alone cannot rule it out. Canonicalize coordinates before issuing
handles or checking duplicates. Specify whitespace, case, separators and
Unicode policy; preserve display spelling separately when needed.

Remove a namespace only according to the grammar. Recursively stripping
prefixes can collapse `refs/heads/main` and `refs/heads/refs/heads/main`.
Choose one-prefix parsing, rejection of a documented subset, or deliberate
aliasing; align error cases and proofs with that choice. Include the namespace
in a key when distinct namespaces may share a short name, or explicitly reject
the collision. Keep a ref's namespace separate from its target object's type: a
lightweight tag can point to a commit.

Apply the policy to schemas, handles, REST path decoding, GraphQL lookup and
store keys together. A fixture-only normalizer cannot repair another reader's
incompatible lookup convention. Include every affected adapter in the plan.

## Protect builder-owned fields

Use a per-entity field policy for `attributes`, patches or overrides.
Distinguish immutable identity and relationships, generated creation/update
timestamps, user-settable lifecycle timestamps and nested public metadata.
Decide which entity kinds expose the escape hatch; make the signatures and
prose agree.

`Omit`, `Readonly`, brands and excess-property checks are compile-time tools.
Variables with extra properties, spreads, JavaScript callers and `unknown`
input can bypass the apparent restriction. Enforce the same boundary at runtime
and at each relevant nesting level. A strict outer object does not make a loose
nested object strict. Prefer an explicit allow-list for small extension shapes;
reject reserved fields rather than silently overwriting them.

Reject unsupported cross-links as well as identity overrides. For example, an
issue's nested pull-request link can violate a contract that deliberately does
not create backing issue rows, even when its title is a valid string. Define
ownership of retained nested objects; shallow freezing does not prevent later
mutation through a caller's alias.

## Exercise the boundary

Use the executable
[schema example](../../../examples/positive/schema-contracts.ts) for default
semantics, canonical-key collisions, nested overrides and login boundaries. The
[type example](../../../examples/diagnostics/fixture-attributes.ts)
shows why a literal's excess-property error is insufficient runtime protection.

For a name limited to 39 ASCII characters, enforce both syntax and length. The
pattern in the executable example counts groups, each of which may contain two
characters: a 77-character alternating name still matches. Use a separate
length constraint. Test 38, 39, 40 and 77 characters, internal repeated
hyphens, controls, case variants and empty input. State whether length means
bytes, UTF-16 units, code points or grapheme clusters for non-ASCII names.

Keep property generators broad enough to include rejected inputs. Compare
accepted, parsed and indexed states independently; do not share all key logic
between implementation and oracle. Include negative controls that remove a
length guard, change normalization, or bypass nested-field rejection.

## Sources

- [Zod migration guide](https://zod.dev/v4/changelog), especially defaults,
  optional properties, record schemas and error customization.
- [Zod API](https://zod.dev/api), especially input/output schemas, objects,
  transforms and string constraints.
- [TypeScript object types](https://www.typescriptlang.org/docs/handbook/2/objects.html),
  including the limits of excess-property checking.
- The dated [source inventory](../../../docs/source-inventory.md) records the
  Simulacat plan and implementation that motivated these reusable checks.
