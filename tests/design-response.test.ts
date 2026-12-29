import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlTitleOf, nonJsonDesignNotice, readDesignPayload } from "../src/designResponse";

const HOST_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="robots" content="noindex">
<title>The app didn&#39;t respond</title>
</head>
<body>
<p>The design request did not finish.</p>
</body>
</html>`;

test("a non-JSON Design body reports status, content type, and the full HTML title", async () => {
  const response = new Response(HOST_HTML, {
    status: 504,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
  const payload = (await readDesignPayload(response)) as { error?: string };
  assert.equal(
    payload.error,
    "POST /api/design returned a non-JSON body. HTTP 504. Content-Type: text/html; charset=utf-8. Title: The app didn't respond",
  );
  assert.doesNotMatch(payload.error || "", /<!doctype html>/i);
  assert.doesNotMatch(payload.error || "", /<meta /i);
});

test("the HTML title is read in full, including an escaped apostrophe", () => {
  assert.equal(htmlTitleOf(HOST_HTML), "The app didn't respond");
  assert.equal(
    nonJsonDesignNotice(502, "text/html", HOST_HTML),
    "POST /api/design returned a non-JSON body. HTTP 502. Content-Type: text/html. Title: The app didn't respond",
  );
});

test("NDJSON Design bodies use the final JSON line and ignore keepalives and progress", async () => {
  const response = new Response(
    '{"keepalive":true}\n{"progress":true,"stage":"Shaping parts","parts":3}\n{"keepalive":true}\n{"error":"The design took too long. Press Design again, or describe a simpler version of the same piece.","code":"TIMEOUT"}\n',
    { status: 200, headers: { "content-type": "application/x-ndjson; charset=utf-8" } },
  );
  const payload = (await readDesignPayload(response)) as { code?: string; keepalive?: boolean };
  assert.equal(payload.code, "TIMEOUT");
  assert.equal(payload.keepalive, undefined);
});

test("JSON Design bodies still parse", async () => {
  const response = new Response(JSON.stringify({ error: "Design cannot run because the design service is not configured.", code: "KEY_MISSING" }), {
    status: 503,
    headers: { "content-type": "application/json" },
  });
  const payload = (await readDesignPayload(response)) as { code?: string };
  assert.equal(payload.code, "KEY_MISSING");
});
