import { fulfillQuote, jsonResponse, readJson } from "../server/actions";

export async function POST(request: Request): Promise<Response> {
  return jsonResponse(fulfillQuote(await readJson(request)));
}
