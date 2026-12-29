import { functionCrash, jsonResponse, readJob, readJson } from "../server/actions.js";

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await readJson(request);
    const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const jobId = typeof record.jobId === "string" ? record.jobId : "";
    return jsonResponse(readJob(jobId));
  } catch (error) {
    return jsonResponse(functionCrash(error));
  }
}
