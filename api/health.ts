import { functionCrash, healthBody, jsonResponse } from "../server/actions.js";

export function GET(): Response {
  try {
    return jsonResponse(healthBody());
  } catch (error) {
    return jsonResponse(functionCrash(error));
  }
}
