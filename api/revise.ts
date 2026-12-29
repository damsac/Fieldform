import { fulfillRevise, functionCrash, readJson } from "../server/actions.js";
import { ndjsonResponse } from "../server/stream.js";

export const config = { maxDuration: 60 };

export async function POST(request: Request): Promise<Response> {
  try {
    const caller = request.headers.get("x-forwarded-for") || "published";
    return ndjsonResponse(
      Promise.resolve()
        .then(async () => fulfillRevise(await readJson(request), caller))
        .catch((error: unknown) => functionCrash(error)),
    );
  } catch (error) {
    return ndjsonResponse(Promise.resolve(functionCrash(error)));
  }
}
