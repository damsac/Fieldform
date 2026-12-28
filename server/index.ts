import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { realizeRecipe, publicDesign } from "../src/engine/design";
import { quoteDesign } from "../src/engine/pricing";
import { validateRecipe } from "../src/engine/validate";
import { designFromPrompt, modelConfigured, reviseDesign } from "./model";
import { geometryBuildFailedError, keyMissingError, publicDesignError } from "./errors";
import type { GeometryRecipe } from "../src/engine/types";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 8787);
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 12;
const hits = new Map<string, number[]>();
const orders: { id: string; title: string; total: number; createdAt: string }[] = [];

type JobState =
  | { status: "pending"; createdAt: number }
  | { status: "done"; createdAt: number; result: ReturnType<typeof publicDesign> }
  | { status: "error"; createdAt: number; httpStatus: number; body: { error: string; code: string; httpStatus?: number } };

const jobs = new Map<string, JobState>();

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

app.use(express.json({ limit: "1mb" }));

function clientIp(req: express.Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function rateLimit(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const ip = clientIp(req);
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    res.status(429).json({ error: "Too many design requests. Wait a few minutes and try again." });
    return;
  }
  recent.push(now);
  hits.set(ip, recent);
  next();
}

function quantityOf(value: unknown): 1 | 5 | 25 {
  return value === 5 || value === 25 ? value : 1;
}

function cleanPrompt(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 2000);
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    modelConfigured: modelConfigured(),
  });
});

async function runDesignJob(prompt: string, quantity: 1 | 5 | 25) {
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

app.post("/api/design", rateLimit, (req, res) => {
  const prompt = cleanPrompt(req.body?.prompt);
  if (!prompt) {
    res.status(400).json({ error: "Describe the piece you want, then press Design." });
    return;
  }
  if (!modelConfigured()) {
    const missing = keyMissingError();
    res.status(missing.status).json({ error: missing.message, code: missing.code });
    return;
  }
  const jobId = newJobId();
  rememberJob(jobId, { status: "pending", createdAt: Date.now() });
  res.status(202).json({ jobId, status: "pending" });
  void runDesignJob(prompt, quantityOf(req.body?.quantity))
    .then((result) => {
      rememberJob(jobId, { status: "done", createdAt: Date.now(), result });
    })
    .catch((error) => {
      const failure = publicDesignError(error);
      console.error(failure.body.code + ": " + failure.body.error);
      rememberJob(jobId, { status: "error", createdAt: Date.now(), httpStatus: failure.status, body: failure.body });
    });
});

function sendJob(res: express.Response, jobId: string): void {
  const job = jobs.get(jobId);
  if (!job) {
    res.status(404).json({ error: "That design job was not found.", code: "JOB_NOT_FOUND" });
    return;
  }
  if (job.status === "pending") {
    res.json({ status: "pending" });
    return;
  }
  if (job.status === "error") {
    res.status(job.httpStatus).json(job.body);
    return;
  }
  res.json({ status: "done", result: job.result });
}

app.post("/api/jobs", (req, res) => {
  const jobId = typeof req.body?.jobId === "string" ? req.body.jobId : "";
  sendJob(res, jobId);
});

app.get("/api/jobs/:id", (req, res) => {
  sendJob(res, String(req.params.id || ""));
});

app.post("/api/revise", rateLimit, async (req, res) => {
  if (!modelConfigured()) {
    const missing = keyMissingError();
    res.status(missing.status).json({ error: missing.message, code: missing.code });
    return;
  }
  const instruction = cleanPrompt(req.body?.instruction);
  if (!instruction) {
    res.status(400).json({ error: "Describe the change you want." });
    return;
  }
  const jobId = newJobId();
  rememberJob(jobId, { status: "pending", createdAt: Date.now() });
  res.status(202).json({ jobId, status: "pending" });
  void (async () => {
    const current = validateRecipe(req.body?.recipe, cleanPrompt(req.body?.recipe?.sourcePrompt) || "custom piece");
    const envelope = await reviseDesign(
      current,
      instruction,
      typeof req.body?.partId === "string" ? req.body.partId : undefined,
      typeof req.body?.partName === "string" ? req.body.partName : undefined,
    );
    try {
      return publicDesign(await realizeRecipe(envelope.recipe, quantityOf(req.body?.quantity), true));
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
});

app.post("/api/rebuild", async (req, res) => {
  try {
    const recipe = validateRecipe(req.body?.recipe, cleanPrompt(req.body?.recipe?.sourcePrompt) || "custom piece");
    if (typeof req.body?.material === "string") {
      recipe.material = req.body.material;
    }
    if (req.body?.color && typeof req.body.color === "object") {
      recipe.color = {
        name: String(req.body.color.name || recipe.color.name).slice(0, 40),
        hex: String(req.body.color.hex || recipe.color.hex),
      };
    }
    const validated = validateRecipe(recipe, recipe.sourcePrompt);
    if (typeof req.body?.material === "string") {
      const { MATERIAL_MAP, isMaterialId } = await import("../src/engine/materials");
      const nextMaterial = String(req.body.material);
      if (isMaterialId(nextMaterial)) {
        validated.material = nextMaterial;
        validated.process = MATERIAL_MAP[nextMaterial].process;
        validated.exportKind = MATERIAL_MAP[nextMaterial].fileKind;
      }
    }
    const result = await realizeRecipe(validated, quantityOf(req.body?.quantity), false);
    res.json(publicDesign(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not rebuild that design.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/quote", (req, res) => {
  try {
    const recipe = validateRecipe(req.body?.recipe, "custom piece");
    const volume = Number(req.body?.volumeMm3) || 1000;
    res.json(quoteDesign(recipe, volume, quantityOf(req.body?.quantity)));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Could not quote." });
  }
});

app.post("/api/order", (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.slice(0, 90) : "Custom piece";
  const total = Number(req.body?.total) || 0;
  const id = "FF-" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const order = { id, title, total, createdAt: new Date().toISOString() };
  orders.push(order);
  res.json({
    ok: true,
    order,
    message: "Order " + id + " is confirmed. This prototype does not take payment.",
  });
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "That design endpoint was not found.", code: "NOT_FOUND" });
});

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(error instanceof Error ? error.message : "Server error.");
  res.status(500).json({ error: "The design server failed while handling the request.", code: "SERVER_ERROR" });
});

if (process.env.NODE_ENV === "production") {
  const dist = path.resolve(__dirname, "../dist");
  app.use(express.static(dist));
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(dist, "index.html"));
  });
}

const HOST = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");

app.listen(PORT, HOST, () => {
  console.log("Fieldform server on http://" + HOST + ":" + PORT);
  if (!modelConfigured()) {
    console.log("Design service is not configured. Design requests will stay unavailable.");
  }
});
