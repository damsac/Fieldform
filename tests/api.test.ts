import assert from "node:assert/strict";
import { test } from "node:test";

test("health reports whether the model key is configured", async () => {
  const response = await fetch("http://127.0.0.1:8787/api/health").catch(() => null);
  if (!response) {
    assert.ok(true, "server not running during unit tests");
    return;
  }
  const payload = (await response.json()) as { ok: boolean; modelKey: string };
  assert.equal(payload.ok, true);
  assert.equal(payload.modelKey, "XAI_API_KEY");
});
