import { fulfillQuote, functionCrash, jsonResponse, readJson } from "../server/actions.js";

export async function POST(request: Request): Promise<Response> {
  try {
    return jsonResponse(fulfillQuote(await readJson(request)));
  } catch (error) {
    return jsonResponse(functionCrash(error));
  }
}
