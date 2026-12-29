import { stampResponseBytes } from "./budget.js";
import { functionCrash, type ActionResult } from "./actions.js";
import type { DesignProgress } from "./progress.js";

export const NDJSON_CONTENT_TYPE = "application/x-ndjson; charset=utf-8";

function line(value: unknown): string {
  return JSON.stringify(value) + "\n";
}

export function ndjsonResponse(
  work: Promise<ActionResult> | ((progress: (event: DesignProgress) => void) => Promise<ActionResult>),
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (value: unknown) => controller.enqueue(encoder.encode(line(value)));
      send({ keepalive: true });
      const timer = setInterval(() => {
        try {
          send({ keepalive: true });
        } catch {
          clearInterval(timer);
        }
      }, 2000);
      try {
        const result = typeof work === "function" ? await work((event) => send(event)) : await work;
        send(stampResponseBytes(result.body));
      } catch (error) {
        send(stampResponseBytes(functionCrash(error).body));
      } finally {
        clearInterval(timer);
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": NDJSON_CONTENT_TYPE, "cache-control": "no-store" },
  });
}
