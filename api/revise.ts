import { fulfillRevise, functionCrash, readJson } from "../server/actions.js";
import { ndjsonResponse } from "../server/stream.js";

export const config = { maxDuration: 300 };

export async function POST(request: Request): Promise<Response> {
  try {
    const caller = request.headers.get("x-forwarded-for") || "published";
    return ndjsonResponse(async (progress) => {
      try {
        return await fulfillRevise(await readJson(request), caller, progress);
      } catch (error) {
        return functionCrash(error);
      }
    });
  } catch (error) {
    return ndjsonResponse(Promise.resolve(functionCrash(error)));
  }
}
