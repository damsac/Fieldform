import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { POST as design } from "../api/design";
import { diagnosticNotice, elapsedNotice, readDesignPayload, withElapsed } from "../src/designResponse";

async function post(body: unknown): Promise<{ status: number; payload: Record<string, unknown> }> {
  const response = await design(
    new Request("http://fieldform.local/api/design", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "diag-" + Math.random().toString(36).slice(2) },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, payload: (await readDesignPayload(response)) as Record<string, unknown> };
}

test("diagnostic ping returns JSON immediately without Claude or geometry", async () => {
  const started = Date.now();
  const { status, payload } = await post({ diagnostic: "ping" });
  assert.equal(status, 200);
  assert.equal(payload.diagnostic, "ping");
  assert.equal(payload.ok, true);
  assert.equal(payload.recipe, undefined);
  const timing = payload.timing as { claudeMs?: number; geometryMs?: number; responseBytes?: number };
  assert.equal(timing.claudeMs, 0);
  assert.equal(timing.geometryMs, 0);
  assert.ok((timing.responseBytes ?? 0) > 0);
  assert.ok(Date.now() - started < 1000);
});

test("diagnostic geometry builds a fixed recipe without Claude", async () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const { status, payload } = await post({ diagnostic: "geometry" });
    assert.equal(status, 200);
    assert.equal(payload.diagnostic, "geometry");
    assert.equal(payload.ok, true);
    assert.ok(Number(payload.triangles) > 0);
    assert.equal(payload.recipe, undefined);
    const timing = payload.timing as { claudeMs?: number; geometryMs?: number };
    assert.equal(timing.claudeMs, 0);
    assert.ok((timing.geometryMs ?? -1) >= 0);
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});

test("diagnostic claude reports a missing key without designing a piece", async () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const { status, payload } = await post({ diagnostic: "claude" });
    assert.equal(status, 200);
    assert.equal(payload.code, "KEY_MISSING");
    assert.equal(payload.diagnostic, "claude");
    assert.equal(payload.recipe, undefined);
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});

test("diagnostic claude makes a tiny Claude call and reports milliseconds", async () => {
  let maxTokens = 0;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk as Buffer));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { max_tokens?: number };
      maxTokens = Number(body.max_tokens) || 0;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ content: [{ type: "text", text: "ok" }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Mock Claude did not bind a port.");
  const previousKey = process.env.ANTHROPIC_API_KEY;
  const previousBase = process.env.ANTHROPIC_API_BASE;
  process.env.ANTHROPIC_API_KEY = "test-key";
  process.env.ANTHROPIC_API_BASE = "http://127.0.0.1:" + address.port;
  try {
    const { status, payload } = await post({ diagnostic: "claude" });
    assert.equal(status, 200);
    assert.equal(payload.diagnostic, "claude");
    assert.equal(payload.ok, true);
    assert.equal(payload.reply, "ok");
    assert.equal(maxTokens, 16);
    const timing = payload.timing as { claudeMs?: number; geometryMs?: number };
    assert.ok((timing.claudeMs ?? -1) >= 0);
    assert.equal(timing.geometryMs, 0);
  } finally {
    server.close();
    if (previousKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previousKey;
    if (previousBase === undefined) delete process.env.ANTHROPIC_API_BASE;
    else process.env.ANTHROPIC_API_BASE = previousBase;
  }
});

test("diagnostic slow streams keepalives and then JSON", async () => {
  const previous = process.env.DESIGN_SLOW_MS;
  process.env.DESIGN_SLOW_MS = "300";
  try {
    const started = Date.now();
    const response = await design(
      new Request("http://fieldform.local/api/design", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diagnostic: "slow" }),
      }),
    );
    const raw = await response.text();
    const elapsed = Date.now() - started;
    assert.match(response.headers.get("content-type") || "", /ndjson/);
    assert.match(raw, /"keepalive":true/);
    const payload = (await readDesignPayload(new Response(raw, { headers: response.headers }))) as Record<string, unknown>;
    assert.equal(payload.diagnostic, "slow");
    assert.equal(payload.ok, true);
    assert.ok(Number(payload.streamedMs) >= 250);
    assert.ok(elapsed >= 250);
    assert.equal(payload.recipe, undefined);
  } finally {
    if (previous === undefined) delete process.env.DESIGN_SLOW_MS;
    else process.env.DESIGN_SLOW_MS = previous;
  }
});

test("diagnostic slow accepts a duration in seconds", async () => {
  const started = Date.now();
  const response = await design(
    new Request("http://fieldform.local/api/design", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diagnostic: "slow", seconds: 1 }),
    }),
  );
  const raw = await response.text();
  const elapsed = Date.now() - started;
  const payload = (await readDesignPayload(new Response(raw, { headers: response.headers }))) as Record<string, unknown>;
  assert.equal(payload.diagnostic, "slow");
  assert.equal(payload.ok, true);
  assert.ok(Number(payload.streamedMs) >= 900);
  assert.ok(elapsed >= 900);
});

test("a custom prompt still requires the model and is not treated as a diagnostic", async () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const { status, payload } = await post({ prompt: "a low cargo rack for a small SUV roof", quantity: 1 });
    assert.equal(status, 200);
    assert.equal(payload.code, "KEY_MISSING");
    assert.equal(payload.diagnostic, undefined);
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});

test("non-JSON Design notices include the client elapsed time", () => {
  assert.equal(elapsedNotice(30120), "after 30.1 s");
  assert.equal(
    withElapsed(
      "POST /api/design returned a non-JSON body. HTTP 502. Content-Type: text/html; charset=utf-8. Title: The app didn't respond",
      30120,
    ),
    "POST /api/design returned a non-JSON body. HTTP 502. Content-Type: text/html; charset=utf-8. Title: The app didn't respond. After 30.1 s.",
  );
  assert.match(
    diagnosticNotice({ diagnostic: "ping", ok: true, timing: { claudeMs: 0, geometryMs: 0, responseBytes: 80 } }, 140),
    /Diagnostic ping returned JSON\..*After 0\.1 s\./,
  );
  assert.match(
    diagnosticNotice({ diagnostic: "slow", ok: true, streamedMs: 45012, timing: { claudeMs: 0, geometryMs: 0, responseBytes: 90 } }, 45100),
    /Diagnostic slow returned JSON\..*Streamed for 45012 ms\..*After 45\.1 s\./,
  );
  assert.match(
    diagnosticNotice(
      { diagnostic: "claude", error: "Design cannot run because the design service is not configured.", code: "KEY_MISSING" },
      80,
    ),
    /^Diagnostic claude failed\. Design cannot run/,
  );
});
