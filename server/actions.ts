import { realizeRecipe, publicDesign } from "../src/engine/design.js";
import { isMaterialId, MATERIAL_MAP } from "../src/engine/materials.js";
import { quoteDesign } from "../src/engine/pricing.js";
import { validateRecipe } from "../src/engine/validate.js";
import type { GeometryRecipe } from "../src/engine/types.js";
import { DesignError, geometryBuildFailedError, keyMissingError, publicDesignError } from "./errors.js";
import { designFromPrompt, modelConfigured, reviseDesign } from "./model.js";

type DesignBody = ReturnType<typeof publicDesign>;

type JobState =
  | { status: "pending"; createdAt: number }
  | { status: "done"; createdAt: number; result: DesignBody }
  | { status: "error"; createdAt: number; httpStatus: number; body: { error: string; code: string; httpStatus?: number } };

export type ActionResult = { status: number; body: unknown };

const jobs = new Map<string, JobState>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 12;
const hits = new Map<string, number[]>();

export function quantityOf(value: unknown): 1 | 5 | 25 {
  return value === 5 || value === 25 ? value : 1;
}

export function cleanPrompt(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 2000);
}

function recordOf(body: unknown): Record<string, unknown> {
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}

function newJobId(): string {
  return "job-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function rememberJob(id: string, state: JobState): void {
  jobs.set(id, state);
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [jobId, job] of jobs) {
    if (job.createdAt < cutoff) jobs.delete(jobId);
  }
}

export function allowDesign(caller: string): boolean {
  const now = Date.now();
  const recent = (hits.get(caller) ?? []).filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    hits.set(caller, recent);
    return false;
  }
  recent.push(now);
  hits.set(caller, recent);
  return true;
}

export function readJob(jobId: string): ActionResult {
  const job = jobs.get(jobId);
  if (!job) {
    return { status: 404, body: { error: "That design job was not found.", code: "JOB_NOT_FOUND" } };
  }
  if (job.status === "pending") return { status: 200, body: { status: "pending" } };
  if (job.status === "error") return { status: job.httpStatus, body: job.body };
  return { status: 200, body: { status: "done", result: job.result } };
}

export async function runDesignJob(prompt: string, quantity: 1 | 5 | 25): Promise<DesignBody> {
  const envelope = await designFromPrompt(prompt);
  let recipe = envelope.recipe;
  let requested: GeometryRecipe | undefined;
  if (!envelope.manufacturable && envelope.closestBuildable) {
    requested = envelope.recipe;
    recipe = envelope.closestBuildable;
  }
  let result;
  try {
    result = await realizeRecipe(recipe, quantity, true);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Geometry build failed.");
    throw geometryBuildFailedError();
  }
  if (requested) {
    result.requestedRecipe = requested;
    result.manufacturing.closestNote =
      envelope.manufacturingNotes ||
      result.manufacturing.closestNote ||
      "The original request could not be manufactured as described, so this is the closest buildable version of the same design.";
  } else if (envelope.manufacturingNotes && result.manufacturing.closestNote) {
    result.manufacturing.closestNote += " " + envelope.manufacturingNotes;
  }
  return publicDesign(result);
}

export function beginDesignJob(prompt: string, quantity: 1 | 5 | 25): string {
  const jobId = newJobId();
  rememberJob(jobId, { status: "pending", createdAt: Date.now() });
  void runDesignJob(prompt, quantity)
    .then((result) => {
      rememberJob(jobId, { status: "done", createdAt: Date.now(), result });
    })
    .catch((error) => {
      const failure = publicDesignError(error);
      console.error(failure.body.code + ": " + failure.body.error);
      rememberJob(jobId, { status: "error", createdAt: Date.now(), httpStatus: failure.status, body: failure.body });
    });
  return jobId;
}

export async function beginReviseJob(
  body: unknown,
): Promise<{ jobId: string } | { failure: ActionResult }> {
  if (!modelConfigured()) {
    const missing = keyMissingError();
    return { failure: { status: missing.status, body: { error: missing.message, code: missing.code } } };
  }
  const record = recordOf(body);
  const instruction = cleanPrompt(record.instruction);
  if (!instruction) {
    return { failure: { status: 400, body: { error: "Describe the change you want." } } };
  }
  const jobId = newJobId();
  rememberJob(jobId, { status: "pending", createdAt: Date.now() });
  void (async () => {
    const current = validateRecipe(record.recipe, cleanPrompt(recordOf(record.recipe).sourcePrompt) || "custom piece");
    const envelope = await reviseDesign(
      current,
      instruction,
      typeof record.partId === "string" ? record.partId : undefined,
      typeof record.partName === "string" ? record.partName : undefined,
    );
    try {
      return publicDesign(await realizeRecipe(envelope.recipe, quantityOf(record.quantity), true));
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Geometry build failed.");
      throw geometryBuildFailedError();
    }
  })()
    .then((result) => {
      rememberJob(jobId, { status: "done", createdAt: Date.now(), result });
    })
    .catch((error) => {
      const failure = publicDesignError(error);
      console.error(failure.body.code + ": " + failure.body.error);
      rememberJob(jobId, { status: "error", createdAt: Date.now(), httpStatus: failure.status, body: failure.body });
    });
  return { jobId };
}

function missingKey(): ActionResult {
  const missing = keyMissingError();
  return { status: missing.status, body: { error: missing.message, code: missing.code } };
}

export async function fulfillDesign(body: unknown, caller = "published"): Promise<ActionResult> {
  const record = recordOf(body);
  const jobId = typeof record.jobId === "string" ? record.jobId.trim() : "";
  if (jobId) return readJob(jobId);
  const prompt = cleanPrompt(record.prompt);
  if (!prompt) return { status: 400, body: { error: "Describe the piece you want, then press Design." } };
  if (!modelConfigured()) return missingKey();
  if (!allowDesign(caller)) {
    return { status: 429, body: { error: "Too many design requests. Wait a few minutes and try again." } };
  }
  try {
    return { status: 200, body: await runDesignJob(prompt, quantityOf(record.quantity)) };
  } catch (error) {
    return publicDesignError(error);
  }
}

export async function fulfillRevise(body: unknown, caller = "published"): Promise<ActionResult> {
  const record = recordOf(body);
  const jobId = typeof record.jobId === "string" ? record.jobId.trim() : "";
  if (jobId) return readJob(jobId);
  if (!modelConfigured()) return missingKey();
  const instruction = cleanPrompt(record.instruction);
  if (!instruction) return { status: 400, body: { error: "Describe the change you want." } };
  if (!allowDesign(caller)) {
    return { status: 429, body: { error: "Too many design requests. Wait a few minutes and try again." } };
  }
  try {
    const current = validateRecipe(record.recipe, cleanPrompt(recordOf(record.recipe).sourcePrompt) || "custom piece");
    const envelope = await reviseDesign(
      current,
      instruction,
      typeof record.partId === "string" ? record.partId : undefined,
      typeof record.partName === "string" ? record.partName : undefined,
    );
    const result = publicDesign(await realizeRecipe(envelope.recipe, quantityOf(record.quantity), true));
    return { status: 200, body: result };
  } catch (error) {
    if (error instanceof Error && !(error instanceof DesignError)) console.error(error.message);
    return publicDesignError(error);
  }
}

export async function fulfillRebuild(body: unknown): Promise<ActionResult> {
  try {
    const record = recordOf(body);
    const recipe = validateRecipe(record.recipe, cleanPrompt(recordOf(record.recipe).sourcePrompt) || "custom piece");
    if (record.color && typeof record.color === "object") {
      const color = record.color as Record<string, unknown>;
      recipe.color = {
        name: String(color.name || recipe.color.name).slice(0, 40),
        hex: String(color.hex || recipe.color.hex),
      };
    }
    if (typeof record.material === "string" && isMaterialId(record.material)) {
      recipe.material = record.material;
    }
    const validated = validateRecipe(recipe, recipe.sourcePrompt);
    if (typeof record.material === "string" && isMaterialId(record.material)) {
      validated.material = record.material;
      validated.process = MATERIAL_MAP[record.material].process;
      validated.exportKind = MATERIAL_MAP[record.material].fileKind;
    }
    const result = await realizeRecipe(validated, quantityOf(record.quantity), false);
    return { status: 200, body: publicDesign(result) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not rebuild that design.";
    return { status: 400, body: { error: message } };
  }
}

export function fulfillQuote(body: unknown): ActionResult {
  try {
    const record = recordOf(body);
    const recipe = validateRecipe(record.recipe, "custom piece");
    const volume = Number(record.volumeMm3) || 1000;
    return { status: 200, body: quoteDesign(recipe, volume, quantityOf(record.quantity)) };
  } catch (error) {
    return { status: 400, body: { error: error instanceof Error ? error.message : "Could not quote." } };
  }
}

const orders: { id: string; title: string; total: number; createdAt: string }[] = [];

export function fulfillOrder(body: unknown): ActionResult {
  const record = recordOf(body);
  const title = typeof record.title === "string" ? record.title.slice(0, 90) : "Custom piece";
  const total = Number(record.total) || 0;
  const id = "FF-" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const order = { id, title, total, createdAt: new Date().toISOString() };
  orders.push(order);
  return {
    status: 200,
    body: {
      ok: true,
      order,
      message: "Order " + id + " is confirmed. This prototype does not take payment.",
    },
  };
}

export function healthBody(): ActionResult {
  return { status: 200, body: { ok: true, modelConfigured: modelConfigured() } };
}

export function functionCrash(error: unknown): ActionResult {
  if (error instanceof DesignError) return publicDesignError(error);
  const message = error instanceof Error && error.message.trim()
    ? error.message
    : "The design function failed before it could return a result.";
  return { status: 500, body: { error: message, code: "FUNCTION_FAILED" } };
}

export function jsonResponse(result: ActionResult): Response {
  return Response.json(result.body, {
    status: result.status,
    headers: { "cache-control": "no-store" },
  });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
