import { jsonResponse, readJob, readJson } from "../server/actions";

export async function POST(request: Request): Promise<Response> {
  const body = await readJson(request);
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const jobId = typeof record.jobId === "string" ? record.jobId : "";
  return jsonResponse(readJob(jobId));
}
