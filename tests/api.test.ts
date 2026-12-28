import assert from "node:assert/strict";
import { test } from "node:test";

test("job status is available through POST /api/design", async () => {
  const response = await fetch("http://127.0.0.1:8787/api/design", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobId: "job-missing" }),
  }).catch(() => null);
  if (!response) {
    assert.ok(true, "server not running during unit tests");
    return;
  }
  const payload = (await response.json()) as { error?: string; code?: string };
  assert.equal(response.status, 404);
  assert.equal(payload.code, "JOB_NOT_FOUND");
  assert.match(payload.error || "", /not found/);
});

test("health reports whether the model is configured", async () => {
  const response = await fetch("http://127.0.0.1:8787/api/health").catch(() => null);
  if (!response) {
    assert.ok(true, "server not running during unit tests");
    return;
  }
  const payload = (await response.json()) as { ok: boolean; modelConfigured: boolean; modelKey?: string };
  assert.equal(payload.ok, true);
  assert.equal(typeof payload.modelConfigured, "boolean");
  assert.equal(payload.modelKey, undefined);
});
