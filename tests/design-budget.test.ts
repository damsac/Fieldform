import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { test } from "node:test";
import { POST as design } from "../api/design";
import { designFailureNotice, readDesignPayload } from "../src/designResponse";
import { errorText } from "../src/text";

const DRAWER_RECIPE = {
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
};

type Timing = { claudeMs?: number; geometryMs?: number; responseBytes?: number };

function envelope(recipe: unknown = DRAWER_RECIPE) {
  return {
    recipe,
    manufacturable: true,
    manufacturingNotes: "",
    closestBuildable: null,
  };
}

function claudeText(text: string) {
  return { content: [{ type: "text", text }] };
}

async function withMockClaude(
  handler: (req: IncomingMessage, res: ServerResponse, calls: number) => void | Promise<void>,
  run: (base: string, calls: () => number) => Promise<void>,
): Promise<void> {
  let calls = 0;
  const server = createServer((req, res) => {
    calls += 1;
    void Promise.resolve(handler(req, res, calls)).catch((error) => {
      res.statusCode = 500;
      res.end(String(error));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Mock Claude did not bind a port.");
  const previous = {
    key: process.env.ANTHROPIC_API_KEY,
    base: process.env.ANTHROPIC_API_BASE,
    deadline: process.env.DESIGN_DEADLINE_MS,
    retry: process.env.DESIGN_MIN_RETRY_MS,
    triangles: process.env.DESIGN_MAX_TRIANGLES,
    bytes: process.env.DESIGN_MAX_RESPONSE_BYTES,
    solids: process.env.DESIGN_MAX_SOLIDS,
  };
  process.env.ANTHROPIC_API_KEY = "test-key";
  process.env.ANTHROPIC_API_BASE = "http://127.0.0.1:" + address.port;
  try {
    await run(process.env.ANTHROPIC_API_BASE, () => calls);
  } finally {
    server.close();
    restore("ANTHROPIC_API_KEY", previous.key);
    restore("ANTHROPIC_API_BASE", previous.base);
    restore("DESIGN_DEADLINE_MS", previous.deadline);
    restore("DESIGN_MIN_RETRY_MS", previous.retry);
    restore("DESIGN_MAX_TRIANGLES", previous.triangles);
    restore("DESIGN_MAX_RESPONSE_BYTES", previous.bytes);
    restore("DESIGN_MAX_SOLIDS", previous.solids);
  }
}

function restore(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function postDesign(prompt: string, caller: string): Promise<{ status: number; payload: Record<string, unknown> }> {
  const response = await design(
    new Request("http://fieldform.local/api/design", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": caller },
      body: JSON.stringify({ prompt, quantity: 1 }),
    }),
  );
  const payload = (await readDesignPayload(response)) as Record<string, unknown>;
  return { status: response.status, payload };
}

function assertTiming(payload: Record<string, unknown>): Timing {
  const timing = payload.timing as Timing | undefined;
  assert.ok(timing, "expected timing on the Design payload");
  assert.equal(typeof timing.claudeMs, "number");
  assert.equal(typeof timing.geometryMs, "number");
  assert.equal(typeof timing.responseBytes, "number");
  assert.ok((timing.claudeMs ?? -1) >= 0);
  assert.ok((timing.geometryMs ?? -1) >= 0);
  assert.ok((timing.responseBytes ?? 0) > 0);
  return timing;
}

test("a hanging Claude call stops at the shared Design deadline", async () => {
  await withMockClaude(
    async (_req, res) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(claudeText(JSON.stringify(envelope()))));
    },
    async (_base, calls) => {
      process.env.DESIGN_DEADLINE_MS = "200";
      const started = Date.now();
      const { status, payload } = await postDesign("a single camp kitchen drawer box", "deadline-hang");
      const elapsed = Date.now() - started;
      assert.equal(status, 200);
      assert.equal(payload.code, "TIMEOUT");
      assert.match(String(payload.error), /took too long/i);
      assert.equal(payload.recipe, undefined);
      assert.equal(calls(), 1);
      assert.ok(elapsed < 1200, "deadline should return well before the hanging Claude reply");
      const timing = assertTiming(payload);
      assert.ok((timing.claudeMs ?? 0) >= 150);
      assert.equal(timing.geometryMs, 0);
    },
  );
});

test("an invalid Claude reply is not retried when too little time remains", async () => {
  await withMockClaude(
    (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(claudeText("this is not a design recipe")));
    },
    async (_base, calls) => {
      process.env.DESIGN_DEADLINE_MS = "400";
      const { status, payload } = await postDesign("a single camp kitchen drawer box", "deadline-retry");
      assert.equal(status, 200);
      assert.equal(payload.code, "CLAUDE_RESPONSE_INVALID");
      assert.match(String(payload.error), /not enough time left to repair/);
      assert.equal(calls(), 1);
      assert.equal(payload.recipe, undefined);
      assertTiming(payload);
    },
  );
});

test("an invalid Claude reply is repaired when enough time remains", async () => {
  await withMockClaude(
    (_req, res, calls) => {
      res.setHeader("content-type", "application/json");
      if (calls === 1) {
        res.end(JSON.stringify(claudeText("this is not a design recipe")));
        return;
      }
      res.end(JSON.stringify(claudeText(JSON.stringify(envelope()))));
    },
    async (_base, calls) => {
      process.env.DESIGN_DEADLINE_MS = "55000";
      const { status, payload } = await postDesign("a single camp kitchen drawer box", "deadline-retry-ok");
      assert.equal(status, 200);
      assert.equal(calls(), 2);
      assert.equal((payload.recipe as { title?: string } | undefined)?.title, "Camp drawer");
      const timing = assertTiming(payload);
      assert.ok((timing.geometryMs ?? 0) >= 0);
    },
  );
});

test("a recipe that is too complex returns JSON and does not substitute a preset", async () => {
  const parts = Array.from({ length: 17 }, (_, index) => ({
    id: "part-" + index,
    name: "Part " + index,
    solids: [{ op: "box", size: [20, 20, 20], at: [index * 24, 0, 10] }],
  }));
  await withMockClaude(
    (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(claudeText(JSON.stringify(envelope({ ...DRAWER_RECIPE, parts })))));
    },
    async () => {
      const { status, payload } = await postDesign("a dense custom rack", "size-complex");
      assert.equal(status, 200);
      assert.equal(payload.code, "GEOMETRY_TOO_COMPLEX");
      assert.match(String(payload.error), /too complex/);
      assert.match(String(payload.error), /did not substitute a preset/);
      assert.equal(payload.recipe, undefined);
      assert.equal(payload.mesh, undefined);
      const timing = assertTiming(payload);
      assert.ok((timing.claudeMs ?? 0) >= 0);
      assert.equal(timing.geometryMs, 0);
    },
  );
});

test("a mesh over the triangle cap returns JSON and does not substitute a preset", async () => {
  await withMockClaude(
    (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(claudeText(JSON.stringify(envelope()))));
    },
    async () => {
      process.env.DESIGN_MAX_TRIANGLES = "1";
      const { status, payload } = await postDesign("a single camp kitchen drawer box", "size-triangles");
      assert.equal(status, 200);
      assert.equal(payload.code, "GEOMETRY_TOO_LARGE");
      assert.match(String(payload.error), /triangles/);
      assert.match(String(payload.error), /did not substitute a preset/);
      assert.equal(payload.recipe, undefined);
      const timing = assertTiming(payload);
      assert.ok((timing.geometryMs ?? -1) >= 0);
    },
  );
});

test("a Design response over the byte cap returns JSON and does not substitute a preset", async () => {
  await withMockClaude(
    (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(claudeText(JSON.stringify(envelope()))));
    },
    async () => {
      process.env.DESIGN_MAX_RESPONSE_BYTES = "500";
      const { status, payload } = await postDesign("a single camp kitchen drawer box", "size-bytes");
      assert.equal(status, 200);
      assert.equal(payload.code, "RESPONSE_TOO_LARGE");
      assert.match(String(payload.error), /bytes/);
      assert.match(String(payload.error), /did not substitute a preset/);
      assert.equal(payload.recipe, undefined);
      assert.equal(payload.mesh, undefined);
      assertTiming(payload);
    },
  );
});

test("a successful Design payload includes Claude, geometry, and response timing", async () => {
  await withMockClaude(
    (_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(claudeText(JSON.stringify(envelope()))));
    },
    async () => {
      const { status, payload } = await postDesign("a single camp kitchen drawer box", "timing-ok");
      assert.equal(status, 200);
      assert.equal((payload.recipe as { title?: string } | undefined)?.title, "Camp drawer");
      const timing = assertTiming(payload);
      const encoded = Buffer.byteLength(JSON.stringify(payload));
      assert.equal(timing.responseBytes, encoded);
    },
  );
});

test("a missing-key Design error includes timing fields", async () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const { status, payload } = await postDesign("a single camp kitchen drawer box", "timing-missing");
    assert.equal(status, 200);
    assert.equal(payload.code, "KEY_MISSING");
    const timing = assertTiming(payload);
    assert.equal(timing.claudeMs, 0);
    assert.equal(timing.geometryMs, 0);
  } finally {
    restore("ANTHROPIC_API_KEY", previous);
  }
});

test("a compact Claude recipe still builds the requested piece", async () => {
  let seen: { stream?: boolean; max_tokens?: number; effort?: string } = {};
  await withMockClaude(
    (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
          stream?: boolean;
          max_tokens?: number;
          output_config?: { effort?: string };
        };
        seen = { stream: body.stream, max_tokens: body.max_tokens, effort: body.output_config?.effort };
        res.setHeader("content-type", "text/event-stream");
        const recipe = {
          ok: true,
          note: "",
          r: {
            t: "Camp drawer",
            p: "print",
            m: "sls_nylon",
            c: ["Charcoal", "#3A4048"],
            w: 2,
            parts: [{ id: "box", n: "Drawer box", solids: [{ o: "box", sz: [120, 80, 40], at: [0, 0, 20] }] }],
          },
          c: null,
        };
        res.write('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":' + JSON.stringify(JSON.stringify(recipe)) + "}}\n\n");
        res.write('event: message_stop\ndata: {"type":"message_stop"}\n\n');
        res.end();
      });
    },
    async () => {
      const { payload } = await postDesign("a single camp kitchen drawer box", "compact-sse");
      assert.equal((payload.recipe as { title?: string } | undefined)?.title, "Camp drawer");
      assert.equal(seen.stream, true);
      assert.equal(seen.max_tokens, 8000);
      assert.equal(seen.effort, "medium");
      assertTiming(payload);
    },
  );
});

test("the client failure notice shows Claude, geometry, and response timing", () => {
  const notice = designFailureNotice(
    {
      error: "The design took too long. Press Design again, or describe a simpler version of the same piece.",
      code: "TIMEOUT",
      timing: { claudeMs: 40120, geometryMs: 0, responseBytes: 214 },
    },
    "Design failed.",
    errorText,
  );
  assert.match(notice, /took too long/);
  assert.match(notice, /Press Design again/);
  assert.match(notice, /Timing: Claude 40120 ms, geometry 0 ms, response 214 bytes\./);
});

test("a streamed Design reports drafted parts before the final recipe", async () => {
  await withMockClaude(
    (req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk as Buffer));
      req.on("end", () => {
        res.setHeader("content-type", "text/event-stream");
        const first = '{"recipe":{"title":"Camp drawer","parts":[{"id":"box","name":"Drawer box","solids":[';
        const rest = '{"op":"box","size":[120,80,40],"at":[0,0,20]}]},{"id":"lid","name":"Lid","solids":[{"op":"box","size":[120,80,8],"at":[0,0,44]}]}]},"manufacturable":true,"manufacturingNotes":"","closestBuildable":null}';
        res.write('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":' + JSON.stringify(first) + "}}\n\n");
        res.write('event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":' + JSON.stringify(rest) + "}}\n\n");
        res.write('event: message_stop\ndata: {"type":"message_stop"}\n\n');
        res.end();
      });
    },
    async () => {
      const response = await design(
        new Request("http://fieldform.local/api/design", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": "progress-sse" },
          body: JSON.stringify({ prompt: "a single camp kitchen drawer box", quantity: 1 }),
        }),
      );
      const raw = await response.text();
      assert.match(raw, /"progress":true/);
      assert.match(raw, /parts drafted|Shaping parts|Reading your idea|Checking it can be built/);
      const payload = (await readDesignPayload(new Response(raw, { headers: response.headers }))) as Record<string, unknown>;
      assert.equal((payload.recipe as { title?: string } | undefined)?.title, "Camp drawer");
    },
  );
});
