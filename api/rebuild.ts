import { fulfillRebuild, jsonResponse, readJson } from "../server/actions";

export async function POST(request: Request): Promise<Response> {
  return jsonResponse(await fulfillRebuild(await readJson(request)));
}
