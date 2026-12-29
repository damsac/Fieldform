import { realizeRecipe, publicDesign } from "../src/engine/design.js";
import { isMaterialId, MATERIAL_MAP, materialsForRecipe, retargetMaterialCopy } from "../src/engine/materials.js";
import { quoteDesign } from "../src/engine/pricing.js";
import { validateRecipe } from "../src/engine/validate.js";
import type { GeometryRecipe } from "../src/engine/types.js";
import {
  DesignError,
  DESIGN_TIMEOUT_MESSAGE,
  emptyTiming,
  geometryBuildFailedError,
  keyMissingError,
  publicDesignError,
  timeoutError,
  type DesignTiming,
} from "./errors.js";
import { designFromPrompt, modelConfigured, reviseDesign } from "./model.js";
import { progressEvent, type ProgressFn } from "./progress.js";
import { diagnosticKind, runDiagnostic } from "./diagnostic.js";
import {
  assertMeshFits,
  assertRecipeFits,
  assertResponseFits,
  createDesignClock,
  MIN_GEOMETRY_MS,
  stampResponseBytes,
  withinDeadline,
  type DesignClock,
} from "./budget.js";

type DesignBody = ReturnType<typeof publicDesign> & { timing: DesignTiming };
type JobResult = ReturnType<typeof publicDesign> & { timing?: DesignTiming };

type JobState =
  | { status: "pending"; createdAt: number }
  | { status: "done"; createdAt: number; result: JobResult }
  | { status: "error"; createdAt: number; httpStatus: number; body: { error: string; code: string; httpStatus?: number; timing?: DesignTiming } };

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

function withTiming(result: ActionResult, timing: DesignTiming): ActionResult {
  if (!result.body || typeof result.body !== "object" || Array.isArray(result.body)) return result;
  const body = result.body as Record<string, unknown>;
  if (body.timing) return result;
  return { status: result.status, body: { ...body, timing } };
}

export function readJob(jobId: string): ActionResult {
  const job = jobs.get(jobId);
  if (!job) {
    return { status: 404, body: { error: "That design job was not found.", code: "JOB_NOT_FOUND", timing: emptyTiming() } };
  }
  if (job.status === "pending") return { status: 200, body: { status: "pending", timing: emptyTiming() } };
  if (job.status === "error") return { status: job.httpStatus, body: job.body };
  return { status: 200, body: { status: "done", result: job.result } };
}

function attachTiming(error: unknown, clock: DesignClock): never {
  if (error instanceof DesignError) {
    error.timing = clock.snapshot();
    throw error;
  }
  if (error instanceof Error && (error.name === "AbortError" || /timed out|aborted|ran out of time|took too long/i.test(error.message))) {
    const timeout = timeoutError(DESIGN_TIMEOUT_MESSAGE);
    timeout.timing = clock.snapshot();
    throw timeout;
  }
  const failed = geometryBuildFailedError();
  failed.timing = clock.snapshot();
  throw failed;
}

export async function runDesignJob(
  prompt: string,
  quantity: 1 | 5 | 25,
  clock = createDesignClock(),
  onProgress?: ProgressFn,
): Promise<DesignBody> {
  const claudeStarted = Date.now();
  let envelope;
  try {
    envelope = await designFromPrompt(prompt, clock, onProgress);
  } catch (error) {
    clock.claudeMs += Date.now() - claudeStarted;
    attachTiming(error, clock);
  }
  clock.claudeMs += Date.now() - claudeStarted;

  let recipe = envelope.recipe;
  let requested: GeometryRecipe | undefined;
  if (!envelope.manufacturable && envelope.closestBuildable) {
    requested = envelope.recipe;
    recipe = envelope.closestBuildable;
  }
  try {
    assertRecipeFits(recipe);
  } catch (error) {
    attachTiming(error, clock);
  }
  if (clock.remaining() < MIN_GEOMETRY_MS) {
    const timeout = timeoutError(DESIGN_TIMEOUT_MESSAGE);
    timeout.timing = clock.snapshot();
    throw timeout;
  }

  onProgress?.(progressEvent("Checking it can be built", recipe.parts.length));
  const geometryStarted = Date.now();
  let result;
  try {
    result = await withinDeadline(
      clock,
      realizeRecipe(recipe, quantity, true),
      DESIGN_TIMEOUT_MESSAGE,
    );
    assertMeshFits(result.mesh.triangles.length);
  } catch (error) {
    clock.geometryMs += Date.now() - geometryStarted;
    console.error(error instanceof Error ? error.message : "Geometry build failed.");
    if (error instanceof DesignError) attachTiming(error, clock);
    if (error instanceof Error && /ran out of time|took too long/i.test(error.message)) attachTiming(error, clock);
    attachTiming(geometryBuildFailedError(), clock);
  }
  clock.geometryMs += Date.now() - geometryStarted;

  if (requested) {
    result.requestedRecipe = requested;
    result.manufacturing.closestNote =
      envelope.manufacturingNotes ||
      result.manufacturing.closestNote ||
      "The original request could not be manufactured as described, so this is the closest buildable version of the same design.";
  } else if (envelope.manufacturingNotes && result.manufacturing.closestNote) {
    result.manufacturing.closestNote += " " + envelope.manufacturingNotes;
  }

  const body: DesignBody = { ...publicDesign(result), timing: clock.snapshot() };
  try {
    const stamped = stampResponseBytes(body);
    assertResponseFits(Buffer.byteLength(JSON.stringify(stamped)));
  } catch (error) {
    attachTiming(error, clock);
  }
  return body;
}

export function beginDesignJob(prompt: string, quantity: 1 | 5 | 25): string {
  const jobId = newJobId();
  const clock = createDesignClock();
  rememberJob(jobId, { status: "pending", createdAt: Date.now() });
  void runDesignJob(prompt, quantity, clock)
    .then((result) => {
      rememberJob(jobId, { status: "done", createdAt: Date.now(), result });
    })
    .catch((error) => {
      const failure = publicDesignError(error, clock.snapshot());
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
  const clock = createDesignClock();
  void (async () => {
    const current = validateRecipe(record.recipe, cleanPrompt(recordOf(record.recipe).sourcePrompt) || "custom piece");
    const claudeStarted = Date.now();
    let envelope;
    try {
      envelope = await reviseDesign(
        current,
        instruction,
        typeof record.partId === "string" ? record.partId : undefined,
        typeof record.partName === "string" ? record.partName : undefined,
        clock,
      );
    } catch (error) {
      clock.claudeMs += Date.now() - claudeStarted;
      attachTiming(error, clock);
    }
    clock.claudeMs += Date.now() - claudeStarted;
    const geometryStarted = Date.now();
    try {
      const result = publicDesign(await realizeRecipe(envelope.recipe, quantityOf(record.quantity), true));
      clock.geometryMs += Date.now() - geometryStarted;
      return { ...result, timing: clock.snapshot() };
    } catch (error) {
      clock.geometryMs += Date.now() - geometryStarted;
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

function missingKey(timing: DesignTiming): ActionResult {
  const missing = keyMissingError();
  return { status: missing.status, body: { error: missing.message, code: missing.code, timing } };
}

export async function fulfillDesign(body: unknown, caller = "published", onProgress?: ProgressFn): Promise<ActionResult> {
  const clock = createDesignClock();
  try {
    const record = recordOf(body);
    const diagnostic = diagnosticKind(record.diagnostic);
    if (diagnostic) return runDiagnostic(diagnostic, clock, record.seconds);
    const jobId = typeof record.jobId === "string" ? record.jobId.trim() : "";
    if (jobId) return withTiming(readJob(jobId), clock.snapshot());
    const prompt = cleanPrompt(record.prompt);
    if (!prompt) {
      return { status: 400, body: { error: "Describe the piece you want, then press Design.", timing: clock.snapshot() } };
    }
    if (!modelConfigured()) return missingKey(clock.snapshot());
    if (!allowDesign(caller)) {
      return {
        status: 429,
        body: { error: "Too many design requests. Wait a few minutes and try again.", timing: clock.snapshot() },
      };
    }
    return { status: 200, body: await runDesignJob(prompt, quantityOf(record.quantity), clock, onProgress) };
  } catch (error) {
    return publicDesignError(error, clock.snapshot());
  }
}

export async function fulfillRevise(body: unknown, caller = "published", onProgress?: ProgressFn): Promise<ActionResult> {
  const clock = createDesignClock();
  const record = recordOf(body);
  const jobId = typeof record.jobId === "string" ? record.jobId.trim() : "";
  if (jobId) return withTiming(readJob(jobId), clock.snapshot());
  if (!modelConfigured()) {
    const missing = keyMissingError();
    return { status: missing.status, body: { error: missing.message, code: missing.code, timing: clock.snapshot() } };
  }
  const instruction = cleanPrompt(record.instruction);
  if (!instruction) return { status: 400, body: { error: "Describe the change you want.", timing: clock.snapshot() } };
  if (!allowDesign(caller)) {
    return { status: 429, body: { error: "Too many design requests. Wait a few minutes and try again.", timing: clock.snapshot() } };
  }
  try {
    const current = validateRecipe(record.recipe, cleanPrompt(recordOf(record.recipe).sourcePrompt) || "custom piece");
    const claudeStarted = Date.now();
    let envelope;
    try {
      envelope = await reviseDesign(
        current,
        instruction,
        typeof record.partId === "string" ? record.partId : undefined,
        typeof record.partName === "string" ? record.partName : undefined,
        clock,
        onProgress,
      );
    } catch (error) {
      clock.claudeMs += Date.now() - claudeStarted;
      throw error;
    }
    clock.claudeMs += Date.now() - claudeStarted;
    onProgress?.(progressEvent("Checking it can be built", envelope.recipe.parts.length));
    const geometryStarted = Date.now();
    const result = publicDesign(await realizeRecipe(envelope.recipe, quantityOf(record.quantity), true));
    clock.geometryMs += Date.now() - geometryStarted;
    return { status: 200, body: { ...result, timing: clock.snapshot() } };
  } catch (error) {
    if (error instanceof Error && !(error instanceof DesignError)) console.error(error.message);
    return publicDesignError(error, clock.snapshot());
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
    const previousMaterial = recipe.material;
    if (typeof record.material === "string" && isMaterialId(record.material)) {
      const allowed = materialsForRecipe(recipe).some((material) => material.id === record.material);
      if (!allowed) {
        return { status: 400, body: { error: "That material does not work for this design." } };
      }
      recipe.material = record.material;
    }
    const validated = validateRecipe(recipe, recipe.sourcePrompt);
    if (typeof record.material === "string" && isMaterialId(record.material)) {
      const nextMaterial = record.material;
      validated.material = nextMaterial;
      validated.process = MATERIAL_MAP[nextMaterial].process;
      validated.exportKind = MATERIAL_MAP[nextMaterial].fileKind;
      if (nextMaterial !== previousMaterial) {
        validated.summary = retargetMaterialCopy(validated.summary, previousMaterial, nextMaterial);
        validated.howItWorks = retargetMaterialCopy(validated.howItWorks, previousMaterial, nextMaterial);
        validated.durability = MATERIAL_MAP[nextMaterial].durability;
        validated.features = validated.features.map((item) => retargetMaterialCopy(item, previousMaterial, nextMaterial));
        validated.highlights = validated.highlights.map((item) => retargetMaterialCopy(item, previousMaterial, nextMaterial));
      }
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
  return { status: 500, body: { error: message, code: "FUNCTION_FAILED", timing: emptyTiming() } };
}

export function jsonResponse(result: ActionResult): Response {
  try {
    const body = stampResponseBytes(result.body);
    return Response.json(body, {
      status: result.status,
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return Response.json(
      {
        error: "The design function failed before it could return a result.",
        code: "FUNCTION_FAILED",
        timing: emptyTiming(),
      },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
