import assert from "node:assert/strict";
import { test } from "node:test";
import { realizeRecipe } from "../src/engine/design";
import { materialsForRecipe } from "../src/engine/materials";
import { validateRecipe } from "../src/engine/validate";
import type { GeometryRecipe } from "../src/engine/types";

const lantern: GeometryRecipe = {
  version: 1,
  title: "Hex camp lantern with folding legs",
  summary: "A six-sided camp lantern that stands on folding legs.",
  sourcePrompt: "a hexagonal camp lantern with folding legs and a hanging loop",
  process: "print",
  material: "sls_nylon",
  color: { name: "Charcoal", hex: "#3A4048" },
  wallMm: 2.2,
  features: ["hexagonal body", "folding legs", "hanging loop"],
  highlights: ["Stands on three folding legs or hangs from a loop."],
  howItWorks: "The legs fold flat against the body for packing, then swing down to stand.",
  durability: "Printed nylon, water-resistant and trail tough.",
  exportKind: "STL",
  parts: [
    {
      id: "body",
      name: "Hex lantern body",
      solids: [
        {
          op: "extrude",
          profile: [
            [28, 0],
            [14, 24],
            [-14, 24],
            [-28, 0],
            [-14, -24],
            [14, -24],
          ],
          height: 70,
          at: [0, 0, 40],
        },
      ],
      cuts: [{ op: "hole", diameter: 18, depth: 80, at: [0, 0, 40], axis: "z" }],
    },
    {
      id: "loop",
      name: "Hanging loop",
      solids: [{ op: "tube", path: [[-10, 0, 78], [-10, 0, 92], [10, 0, 92], [10, 0, 78]], radius: 2.4 }],
    },
    {
      id: "legs",
      name: "Folding legs",
      solids: [
        { op: "hinge", length: 10, radius: 3, at: [18, 0, 12], axis: "y" },
        { op: "box", size: [8, 8, 36], at: [22, 0, 18], rotate: [0, 18, 0] },
        { op: "box", size: [8, 8, 36], at: [-12, 18, 18], rotate: [18, 0, 120] },
        { op: "box", size: [8, 8, 36], at: [-12, -18, 18], rotate: [-18, 0, -120] },
      ],
    },
  ],
};

const cooler: GeometryRecipe = {
  version: 1,
  title: "Hard cooler with mountain engraving",
  summary: "A rotomolded cooler with a mountain relief around the sides.",
  sourcePrompt: "yeti style cooler with a cool mountain engraving around the side",
  process: "mold",
  material: "hdpe",
  color: { name: "Desert Tan", hex: "#D5C3A5" },
  wallMm: 28,
  features: ["thick insulated walls", "overhanging lid", "mountain engraving"],
  highlights: ["Mountain relief wraps the cooler sides."],
  howItWorks: "The lid lifts off the insulated body and latches closed.",
  durability: "Rotomolded HDPE with thick insulated walls.",
  exportKind: "STL",
  parts: [
    {
      id: "body",
      name: "Cooler body",
      solids: [{ op: "hollowBox", size: [420, 280, 260], wall: 28, at: [0, 0, 140], round: 22, open: "+z" }],
    },
    {
      id: "lid",
      name: "Cooler lid",
      solids: [{ op: "box", size: [436, 296, 42], at: [0, 0, 292], round: 24 }],
    },
    {
      id: "engraving",
      name: "Mountain engraving",
      solids: [{ op: "engrave", motif: "mountain", face: "+y", at: [0, 142, 140], size: [260, 90], depth: 4 }],
    },
    {
      id: "latch",
      name: "Front latches",
      solids: [
        { op: "latch", at: [-90, 150, 250] },
        { op: "latch", at: [90, 150, 250] },
      ],
    },
  ],
};

const cargo: GeometryRecipe = {
  version: 1,
  title: "Cargo insert with drawer and fold-out stove deck",
  summary: "A vehicle cargo insert with one drawer and a fold-out stove platform.",
  sourcePrompt: "custom insert with one drawer and a fold-out stove platform",
  process: "cnc",
  material: "birch_plywood",
  color: { name: "Natural Birch", hex: "#D9B27C" },
  wallMm: 15,
  features: ["one drawer", "fold-out stove platform"],
  highlights: ["One sliding drawer and a hinged stove deck."],
  howItWorks: "The drawer slides out on the left. The stove deck folds down from the right bay.",
  durability: "Baltic birch plywood.",
  exportKind: "STL",
  parts: [
    {
      id: "cabinet",
      name: "Cabinet shell",
      solids: [{ op: "hollowBox", size: [900, 700, 220], wall: 15, at: [0, 0, 110], open: "+y" }],
    },
    {
      id: "drawer",
      name: "Sliding drawer",
      solids: [{ op: "drawer", size: [380, 520, 140], at: [-220, 40, 90], pullOut: 120, wall: 10 }],
    },
    {
      id: "platform",
      name: "Fold-out stove platform",
      solids: [
        { op: "box", size: [380, 320, 16], at: [220, 500, 90] },
        { op: "hinge", length: 340, radius: 6, at: [220, 350, 90], axis: "x" },
      ],
    },
  ],
};

test("novel hex lantern recipe builds a mesh and STL", async () => {
  const recipe = validateRecipe(lantern, lantern.sourcePrompt);
  const result = await realizeRecipe(recipe, 1, false);
  assert.ok(result.mesh.triangles.length > 50);
  assert.equal(result.fileKind, "STL");
  assert.match(result.fileText, /solid /);
  assert.ok(result.mesh.parts.some((part) => part.id === "legs"));
});

test("cooler engraving recipe builds raised relief", async () => {
  const recipe = validateRecipe(cooler, cooler.sourcePrompt);
  const result = await realizeRecipe(recipe, 1, false);
  assert.ok(result.mesh.parts.some((part) => part.id === "engraving"));
  assert.ok(result.dimensionsMm.length > 300);
});

test("drawer and fold-out cargo recipe stays a custom assembly", async () => {
  const recipe = validateRecipe(cargo, cargo.sourcePrompt);
  const result = await realizeRecipe(recipe, 1, false);
  assert.equal(result.recipe.parts.length, 3);
  assert.ok(result.mesh.parts.some((part) => part.id === "drawer"));
  assert.ok(result.mesh.parts.some((part) => part.id === "platform"));
});

test("oversize nylon design is scaled as the same piece", async () => {
  const huge = validateRecipe(
    {
      ...lantern,
      parts: [
        {
          id: "body",
          name: "Huge body",
          solids: [{ op: "box", size: [800, 400, 200], at: [0, 0, 100] }],
        },
      ],
    },
    "huge nylon box",
  );
  const result = await realizeRecipe(huge, 1, false);
  assert.ok(Math.max(result.dimensionsMm.length, result.dimensionsMm.width, result.dimensionsMm.height) <= 320);
  assert.ok(result.manufacturing.adjustments.length > 0);
});

test("material choices stay in the designed piece's family", () => {
  const rack = materialsForRecipe({ material: "alu_5052", process: "cnc" }).map((material) => material.id);
  assert.deepEqual(rack, ["alu_5052", "ti_gr5"]);
  const bag = materialsForRecipe({ material: "xpac_vx21", process: "sew" }).map((material) => material.id);
  assert.deepEqual(bag, ["ultra_200x", "xpac_vx21", "cordura_1000d", "waxed_canvas"]);
  const listed = materialsForRecipe({
    material: "alu_5052",
    process: "sheet",
    materials: ["alu_5052", "birch_plywood", "ultra_200x"],
  }).map((material) => material.id);
  assert.deepEqual(listed, ["alu_5052"]);
});

test("a compact recipe with short keys validates as the same piece", () => {
  const recipe = validateRecipe(
    {
      t: "Camp drawer",
      p: "print",
      m: "sls_nylon",
      c: ["Charcoal", "#3A4048"],
      w: 2,
      parts: [{ id: "box", n: "Drawer box", solids: [{ o: "box", sz: [120, 80, 40], at: [0, 0, 20] }] }],
    },
    "a single camp kitchen drawer box",
  );
  assert.equal(recipe.title, "Camp drawer");
  assert.equal(recipe.parts[0]?.name, "Drawer box");
  assert.equal(recipe.parts[0]?.solids[0]?.op, "box");
  assert.equal(recipe.color.hex, "#3A4048");
});
