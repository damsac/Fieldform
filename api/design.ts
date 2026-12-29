import { fulfillDesign, functionCrash, jsonResponse, readJson } from "../server/actions.js";

export const config = { maxDuration: 60 };

export async function POST(request: Request): Promise<Response> {
  try {
    const caller = request.headers.get("x-forwarded-for") || "published";
    return await Promise.resolve()
      .then(async () => jsonResponse(await fulfillDesign(await readJson(request), caller)))
      .catch((error: unknown) => jsonResponse(functionCrash(error)));
  } catch (error) {
    try {
      return jsonResponse(functionCrash(error));
    } catch {
      return new Response(
        JSON.stringify({
          error: "The design function failed before it could return a result.",
          code: "FUNCTION_FAILED",
          timing: { claudeMs: 0, geometryMs: 0, responseBytes: 0 },
        }),
        { status: 500, headers: { "content-type": "application/json", "cache-control": "no-store" } },
      );
    }
  }
}
