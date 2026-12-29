import { fulfillRebuild, functionCrash, jsonResponse, readJson } from "../server/actions.js";

export const config = { maxDuration: 300 };

export async function POST(request: Request): Promise<Response> {
  try {
    return jsonResponse(await fulfillRebuild(await readJson(request)));
  } catch (error) {
    return jsonResponse(functionCrash(error));
  }
}
