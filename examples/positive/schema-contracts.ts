// Linked from skills/typescript-boundaries-and-validation/SKILL.md.
// Run after type-checking: bun run positive/schema-contracts.ts.
import * as z from "zod";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// Output defaults bypass transforms; input prefaults traverse them.
const Upper = z.string().trim().toUpperCase();
assert(Upper.default(" raw ").parse(undefined) === " raw ", "default bypass");
assert(Upper.prefault(" raw ").parse(undefined) === "RAW", "prefault transform");
const OptionalDefault = z.strictObject({ label: z.string().default("x").optional() });
assert(OptionalDefault.parse({}).label === "x", "optional default insertion");

// The ASCII grammar needs a total-length limit independent of regex groups.
const Login = z.string().min(1).max(39).regex(/^[A-Za-z0-9](?:-?[A-Za-z0-9])*$/);
const oldPattern = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/;
const alternating = "a-".repeat(38) + "a";
assert(alternating.length === 77 && oldPattern.test(alternating), "regex control");
for (const length of [38, 39]) {
  assert(Login.safeParse("a".repeat(length)).success, `accepted length ${length}`);
}
for (const value of ["a".repeat(40), alternating, "", "-a", "a-", "a--b", "a\nb"]) {
  assert(!Login.safeParse(value).success, `invalid login ${JSON.stringify(value)}`);
}
assert(Login.parse("Mixed-Case") === "Mixed-Case", "preserve display spelling");

// Strictness is deliberate at both nesting levels, including spread values.
export const Attributes = z.strictObject({
  title: z.string().min(1),
  metadata: z.strictObject({ label: z.string() }).optional(),
  closedAt: z.iso.datetime().optional(),
});
export type AttributesInput = z.input<typeof Attributes>;
const spread = { title: "Title", metadata: { label: "Public", ownerId: 7 } };
const staticallyAssignable: AttributesInput = spread;
assert(!Attributes.safeParse(staticallyAssignable).success, "nested override");
assert(!Attributes.safeParse({ title: "Title", ownerId: 7 }).success, "owner override");
assert(!Attributes.safeParse({ title: "Title", pull_request: { url: "https://x.test" } }).success,
  "unsupported cross-link");
assert(Attributes.safeParse({ title: "Title", closedAt: "2026-12-06T00:00:00Z" }).success,
  "permitted lifecycle timestamp");
const shallowOnly = z.strictObject({ title: z.string(), metadata: z.looseObject({ label: z.string() }) });
assert(shallowOnly.safeParse(spread).success, "shallow strictness control");

// Demonstrate the domain contract before choosing a normalizer.
function refKey(full: string): string {
  const prefix = "refs/";
  if (!full.startsWith(prefix)) throw new Error("full ref required");
  const key = full.slice(prefix.length);
  if (!(key.startsWith("heads/") || key.startsWith("tags/"))) {
    throw new Error("unsupported namespace");
  }
  if (key.slice(key.indexOf("/") + 1).length === 0) throw new Error("empty name");
  return key;
}
const distinctRefs = ["refs/heads/main", "refs/heads/refs/heads/main", "refs/tags/main"];
assert(new Set(distinctRefs.map(refKey)).size === 3, "preserve namespace and name");
function lossy(full: string): string {
  return full.replace(/^(?:refs\/(?:heads|tags)\/)+/, "");
}
assert(lossy(lossy(distinctRefs[0]!)) === lossy(distinctRefs[0]!), "lossy idempotence");
assert(lossy(distinctRefs[0]!) === lossy(distinctRefs[1]!), "collision control");

// Parsing each row cannot establish cross-table integrity.
const Coordinate = z.string().trim().min(1).regex(/^[A-Za-z0-9-]+$/);
const ParsedState = z.strictObject({
  owners: z.array(z.strictObject({ name: Coordinate })),
  projects: z.array(z.strictObject({ owner: Coordinate, name: Coordinate })),
});
type Parsed = z.output<typeof ParsedState>;
function checkRelations(state: Parsed): void {
  const owners = new Set(state.owners.map((row) => row.name.toLowerCase()));
  assert(owners.size === state.owners.length, "canonical duplicate owner");
  for (const project of state.projects) {
    assert(owners.has(project.owner.toLowerCase()), "missing owner");
  }
}
const raw = { owners: [{ name: " Acme " }], projects: [{ owner: " Acme ", name: "demo" }] };
const parsed = ParsedState.parse(raw);
checkRelations(parsed);
assert(JSON.stringify(ParsedState.parse(parsed)) === JSON.stringify(parsed), "reparse contract");
const inconsistent = z.strictObject({
  owners: z.array(z.strictObject({ name: z.string() })),
  projects: z.array(z.strictObject({ owner: Coordinate, name: Coordinate })),
}).parse(raw);
function rejects(run: () => void): boolean {
  try { run(); return false; } catch { return true; }
}
assert(rejects(() => checkRelations(inconsistent)), "cross-table normalization control");
assert(rejects(() => checkRelations(ParsedState.parse({
  owners: [{ name: " Acme " }, { name: "acme" }], projects: [],
}))), "duplicate after normalization");

// Explicit rows can still activate time/random callbacks in missing fields.
let defaultCalls = 0;
const Installation = z.strictObject({
  id: z.int().positive(),
  updatedAt: z.string().default(() => { defaultCalls += 1; return "implicit"; }),
});
Installation.parse({ id: 1, updatedAt: "fixed" });
assert(Number(defaultCalls) === 0, "complete deterministic row");
Installation.parse({ id: 1 });
assert(Number(defaultCalls) === 1, "implicit default tripwire control");

console.log("Schema contract checks passed, including all negative controls.");
