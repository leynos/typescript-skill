// Linked from skills/typescript-boundaries-and-validation/SKILL.md.
// Structural types do not seal public extension objects at runtime.
import type { AttributesInput } from "../positive/schema-contracts.js";

type Row = { readonly id: number; readonly title: string };
type Patch = Omit<Row, "id">;

// @ts-expect-error A fresh literal rejects a known builder-owned field.
const literal: Patch = { id: 2, title: "Title" };
const larger = { id: 2, title: "Title" };
const fromVariable: Patch = larger;
const fromSpread: Patch = { ...larger };
void [literal, fromVariable, fromSpread];

const nestedLiteral: AttributesInput = {
  title: "Title",
  metadata: {
    label: "Public",
    // @ts-expect-error Nested fresh literals reject an undeclared identity field.
    ownerId: 7,
  },
};
const nestedVariable = { title: "Title", metadata: { label: "Public", ownerId: 7 } };
const allowedByStructure: AttributesInput = nestedVariable;
// Runtime rejection of this shape is exercised by the linked positive example.
void [nestedLiteral, allowedByStructure];
