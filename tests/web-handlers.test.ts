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
