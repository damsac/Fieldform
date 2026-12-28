import { fulfillRevise, jsonResponse, readJson } from "../server/actions";

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const caller = request.headers.get("x-forwarded-for") || "published";
  return jsonResponse(await fulfillRevise(await readJson(request), caller));
}
