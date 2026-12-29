import assert from "node:assert/strict";
import { test } from "node:test";
import { readDesignResult } from "../src/designGuard";
import { validateRecipe } from "../src/engine/validate";
import { errorText, textOf } from "../src/text";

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

test("design text and checks unwrap { code, message } before render", () => {
  const note = { code: "CLOSEST", message: "This is the closest buildable version of the same windscreen." };
  const parsed = readDesignResult({
    ...cooler,
    recipe: {
      ...cooler.recipe,
      title: { code: "TITLE", message: "Folding titanium windscreen" },
      summary: { code: "SUMMARY", message: "A fold-flat titanium stove screen." },
      howItWorks: { code: "USE", message: "The panels fold around the stove." },
      durability: { code: "MAT", message: "Grade 5 titanium sheet." },
      highlights: [{ code: "FOLD", message: "Folds flat inside the pot." }, "Weighs very little."],
      color: { name: { code: "COLOR", message: "Bare titanium" }, hex: "#C5C7C9" },
    },
    manufacturing: {
      ok: false,
      checks: [
        { id: "wall", label: "Wall thickness", status: "pass", detail: "Within range." },
        { code: "SIZE", message: "The first sketch was wider than the titanium sheet." },
      ],
      adjustments: [{ code: "SCALE", message: "The same screen was scaled to the sheet." }],
      closestNote: note,
    },
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.design.recipe.title, "Folding titanium windscreen");
  assert.equal(parsed.design.recipe.summary, "A fold-flat titanium stove screen.");
  assert.equal(parsed.design.recipe.howItWorks, "The panels fold around the stove.");
  assert.equal(parsed.design.recipe.durability, "Grade 5 titanium sheet.");
  assert.deepEqual(parsed.design.recipe.highlights, ["Folds flat inside the pot.", "Weighs very little."]);
  assert.equal(parsed.design.recipe.color.name, "Bare titanium");
  assert.equal(parsed.design.manufacturing.closestNote, note.message);
  assert.equal(parsed.design.manufacturing.adjustments[0], "The same screen was scaled to the sheet.");
  const warning = parsed.design.manufacturing.checks.find((check) => check.status !== "pass");
  assert.equal(warning?.detail, "The first sketch was wider than the titanium sheet.");
  assert.equal(JSON.stringify(parsed.design).includes('{"code"'), false);
});

test("error payloads unwrap { code, message } to the message", () => {
  const nested = { error: { code: "CLAUDE_REJECTED", message: "Claude rejected the design request (HTTP 400)." } };
  const top = { code: "TIMEOUT", message: "The design request timed out." };
  assert.equal(errorText(nested, "fallback"), "Claude rejected the design request (HTTP 400).");
  assert.equal(errorText(top, "fallback"), "The design request timed out.");
  assert.equal(errorText({ error: "Design cannot run because the design service is not configured.", code: "KEY_MISSING" }, "fallback"), "Design cannot run because the design service is not configured.");
  assert.equal(textOf({ code: "NOTE", message: "Walls were thickened." }), "Walls were thickened.");
});

test("the model recipe keeps a { code, message } highlight as its message", () => {
  const recipe = validateRecipe(
    {
      title: { code: "TITLE", message: "Folding titanium windscreen" },
      summary: { code: "SUMMARY", message: "A fold-flat titanium stove screen." },
      howItWorks: { code: "USE", message: "The panels fold around the stove." },
      durability: { code: "MAT", message: "Grade 5 titanium sheet." },
      highlights: [{ code: "FOLD", message: "Folds flat inside the pot." }],
      material: "ti_gr5",
      process: "sheet",
      color: { name: "Bare titanium", hex: "#C5C7C9" },
      wallMm: 0.6,
      parts: [{ id: "panel", name: "Screen", solids: [{ op: "panel", size: [120, 80], thickness: 0.6 }] }],
    },
    "a folding titanium windscreen",
  );
  assert.equal(recipe.title, "Folding titanium windscreen");
  assert.deepEqual(recipe.highlights, ["Folds flat inside the pot."]);
  assert.equal(recipe.summary, "A fold-flat titanium stove screen.");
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
