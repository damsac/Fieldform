import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as design } from "../api/design";
import { POST as rebuild } from "../api/rebuild";

test("published design function returns the missing-key JSON", async () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const response = await design(
      new Request("http://fieldform.local/api/design", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "a single camp kitchen drawer box", quantity: 1 }),
      }),
    );
    const payload = (await response.json()) as { error?: string; code?: string };
    assert.equal(response.status, 503);
    assert.equal(payload.code, "KEY_MISSING");
    assert.match(payload.error || "", /not configured/);
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});

test("published rebuild function returns a mesh without the model", async () => {
  const response = await rebuild(
    new Request("http://fieldform.local/api/rebuild", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        quantity: 1,
        recipe: {
          version: 1,
          title: "Camp drawer",
          summary: "A single camp kitchen drawer box.",
          sourcePrompt: "a single camp kitchen drawer box",
          process: "print",
          material: "sls_nylon",
          color: { name: "Charcoal", hex: "#3A4048" },
          wallMm: 2,
          features: ["drawer box"],
          highlights: ["One box."],
          howItWorks: "The box slides into a camp kitchen.",
          durability: "Printed nylon.",
          exportKind: "STL",
          parts: [
            {
              id: "box",
              name: "Drawer box",
              solids: [{ op: "box", size: [120, 80, 40], at: [0, 0, 20] }],
            },
          ],
        },
      }),
    }),
  );
  const payload = (await response.json()) as { recipe?: { title?: string }; mesh?: { triangles?: unknown[] } };
  assert.equal(response.status, 200);
  assert.equal(payload.recipe?.title, "Camp drawer");
  assert.ok((payload.mesh?.triangles?.length || 0) > 0);
});
