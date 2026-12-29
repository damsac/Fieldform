import { fulfillOrder, functionCrash, jsonResponse, readJson } from "../server/actions.js";

export async function POST(request: Request): Promise<Response> {
  try {
    return jsonResponse(fulfillOrder(await readJson(request)));
  } catch (error) {
    return jsonResponse(functionCrash(error));
  }
}
