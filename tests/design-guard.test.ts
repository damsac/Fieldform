import assert from "node:assert/strict";
import { test } from "node:test";
import { readDesignResult } from "../src/designGuard";

const cooler = {
  recipe: {
    title: "Hard cooler",
    summary: "A rotomolded cooler.",
    process: "mold",
    material: "hdpe",
    color: { name: "Desert Tan", hex: "#D5C3A5" },
    highlights: ["Thick walls."],
    howItWorks: "The lid lifts off.",
    durability: "Rotomolded HDPE.",
  },
  mesh: {
    triangles: [{ partId: "body", a: [0, 0, 0], b: [1, 0, 0], c: [0, 1, 0], colorHex: "#D5C3A5" }],
    bounds: { min: [0, 0, 0], max: [1, 1, 1] },
    parts: [{ id: "body", name: "Cooler body" }],
    volumeMm3: 1000,
  },
  manufacturing: { ok: true, checks: [], adjustments: [], closestNote: null },
  quote: { unitPrice: 100, quantity: 1, discountPct: 0, shipping: 10, total: 110, leadTime: "7 days" },
  weightGrams: 1200,
  dimensionsMm: { length: 400, width: 280, height: 300 },
  fileName: "cooler.stl",
  fileKind: "STL",
  fileText: "solid cooler",
  requestedRecipe: null,
  modelUsed: true,
};

test("a complete design result is accepted", () => {
  const parsed = readDesignResult(cooler);
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.design.recipe.title, "Hard cooler");
});

test("a broken design result is rejected before render", () => {
  const parsed = readDesignResult({
    recipe: { title: "x", material: "not-a-material", highlights: { a: 1 }, color: null },
    quote: null,
    mesh: { triangles: [{ partId: null, a: [0, 0, 0], b: [1, 0, 0], c: [0, 1, 0] }], bounds: { min: [0, 0, 0], max: [1, 1, 1] }, parts: [] },
  });
  assert.equal(parsed.ok, false);
  if (!parsed.ok) assert.match(parsed.error, /usable title, material, color, or description/);
});
