import { healthBody, jsonResponse } from "../server/actions";

export function GET(): Response {
  return jsonResponse(healthBody());
}
