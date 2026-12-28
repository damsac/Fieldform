import { fulfillRevise, functionCrash, jsonResponse, readJson } from "../server/actions.js";

export const config = { maxDuration: 60 };

export async function POST(request: Request): Promise<Response> {
  try {
    const caller = request.headers.get("x-forwarded-for") || "published";
    return jsonResponse(await fulfillRevise(await readJson(request), caller));
  } catch (error) {
    return jsonResponse(functionCrash(error));
  }
}
