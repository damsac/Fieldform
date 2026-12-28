import { fulfillOrder, jsonResponse, readJson } from "../server/actions";

export async function POST(request: Request): Promise<Response> {
  return jsonResponse(fulfillOrder(await readJson(request)));
}
