import assert from "node:assert/strict";
import { test } from "node:test";
import { POST as design } from "../api/design";
import { POST as rebuild } from "../api/rebuild";
import { POST as revise } from "../api/revise";
import { readDesignPayload } from "../src/designResponse";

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
    const payload = (await readDesignPayload(response)) as { error?: string; code?: string };
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /ndjson/);
    assert.equal(payload.code, "KEY_MISSING");
    assert.match(payload.error || "", /not configured/);
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});

test("published revise function streams the missing-key JSON", async () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const response = await revise(
      new Request("http://fieldform.local/api/revise", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          instruction: "make it twice as long and add a second drawer",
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
            parts: [{ id: "box", name: "Drawer box", solids: [{ op: "box", size: [120, 80, 40], at: [0, 0, 20] }] }],
          },
        }),
      }),
    );
    const payload = (await readDesignPayload(response)) as { error?: string; code?: string };
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /ndjson/);
    assert.equal(payload.code, "KEY_MISSING");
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

test("switching material updates the shopping copy", async () => {
  const response = await rebuild(
    new Request("http://fieldform.local/api/rebuild", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        quantity: 1,
        material: "ti_gr5",
        color: { name: "Raw Finish", hex: "#B9B3AA" },
        recipe: {
          version: 1,
          title: "Low SUV Roof Cargo Rack",
          summary: "A low aluminum rack that sits close to a small SUV roof.",
          sourcePrompt: "a low cargo rack for a small SUV roof",
          process: "cnc",
          material: "alu_5052",
          color: { name: "Raw Finish", hex: "#C4CCD4" },
          wallMm: 2,
          features: ["aluminum rails"],
          highlights: ["5052 aluminum, light and strong."],
          howItWorks: "The aluminum rack sits close to the roof.",
          durability: "5052 aluminum, naturally corrosion-resistant and light.",
          exportKind: "DXF",
          parts: [
            { id: "rail-left", name: "Left rail", solids: [{ op: "box", size: [420, 36, 28], at: [0, -180, 40] }] },
            { id: "rail-right", name: "Right rail", solids: [{ op: "box", size: [420, 36, 28], at: [0, 180, 40] }] },
          ],
        },
      }),
    }),
  );
  const payload = (await response.json()) as {
    recipe?: { material?: string; summary?: string; durability?: string; howItWorks?: string; highlights?: string[] };
  };
  assert.equal(response.status, 200);
  assert.equal(payload.recipe?.material, "ti_gr5");
  assert.match(payload.recipe?.summary || "", /Grade 5 Titanium/);
  assert.doesNotMatch(payload.recipe?.summary || "", /aluminum/i);
  assert.match(payload.recipe?.durability || "", /titanium/i);
  assert.match(payload.recipe?.howItWorks || "", /Grade 5 Titanium/);
  assert.match(payload.recipe?.highlights?.[0] || "", /Grade 5 Titanium/);
});

test("node loads the compiled published design function and returns JSON", async () => {
  const { mkdtempSync, writeFileSync, symlinkSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { spawnSync } = await import("node:child_process");
  const out = mkdtempSync(join(tmpdir(), "fieldform-fn-"));
  try {
    const compiled = spawnSync(
      "npx",
      ["tsc", "-p", "tsconfig.server.json", "--noEmit", "false", "--outDir", out, "--rootDir", "."],
      { encoding: "utf8" },
    );
    assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
    writeFileSync(join(out, "package.json"), JSON.stringify({ type: "module" }));
    symlinkSync(join(process.cwd(), "node_modules"), join(out, "node_modules"));
    const script = `
      const design = await import(${JSON.stringify("file://" + join(out, "api/design.js"))});
      const rebuild = await import(${JSON.stringify("file://" + join(out, "api/rebuild.js"))});
      delete process.env.ANTHROPIC_API_KEY;
      const designed = await design.POST(new Request("http://fieldform.local/api/design", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "a fold-flat titanium windscreen for a backpacking stove", quantity: 1 }),
      }));
      const designText = await designed.text();
      const designLines = designText.trim().split(/\\n+/).map((line) => line.trim()).filter(Boolean);
      const designBody = JSON.parse(designLines[designLines.length - 1]);
      const rebuilt = await rebuild.POST(new Request("http://fieldform.local/api/rebuild", {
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
            parts: [{ id: "box", name: "Drawer box", solids: [{ op: "box", size: [120, 80, 40], at: [0, 0, 20] }] }],
          },
        }),
      }));
      const rebuildBody = await rebuilt.json();
      console.log(JSON.stringify({
        designStatus: designed.status,
        designCode: designBody.code,
        rebuildStatus: rebuilt.status,
        triangles: rebuildBody.mesh?.triangles?.length || 0,
      }));
    `;
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const result = JSON.parse(run.stdout.trim()) as {
      designStatus: number;
      designCode: string;
      rebuildStatus: number;
      triangles: number;
    };
    assert.equal(result.designStatus, 200);
    assert.equal(result.designCode, "KEY_MISSING");
    assert.equal(result.rebuildStatus, 200);
    assert.ok(result.triangles > 0);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
