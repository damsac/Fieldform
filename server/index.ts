import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { quoteDesign } from "../src/engine/pricing.js";
import { validateRecipe } from "../src/engine/validate.js";
import {
  beginDesignJob,
  beginReviseJob,
  cleanPrompt,
  fulfillDesign,
  fulfillRebuild,
  healthBody,
  quantityOf,
  readJob,
} from "./actions.js";
import { emptyTiming, keyMissingError } from "./errors.js";
import { modelConfigured } from "./model.js";
import { stampResponseBytes } from "./budget.js";
import { NDJSON_CONTENT_TYPE } from "./stream.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 8787);
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 12;
const hits = new Map<string, number[]>();
const orders: { id: string; title: string; total: number; createdAt: string }[] = [];

app.use(express.json({ limit: "1mb" }));

function clientIp(req: express.Request): string {
  return req.ip || req.socket.remoteAddress || "unknown";
}

function rateLimit(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const ip = clientIp(req);
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    res.status(429).json(stampResponseBytes({ error: "Too many design requests. Wait a few minutes and try again.", timing: emptyTiming() }));
    return;
  }
  recent.push(now);
  hits.set(ip, recent);
  next();
}

app.get("/api/health", (_req, res) => {
  const health = healthBody();
  res.status(health.status).json(health.body);
});

function sendDesign(res: express.Response, status: number, body: Record<string, unknown>): void {
  const timed = body.timing ? body : { ...body, timing: emptyTiming() };
  res.status(status).json(stampResponseBytes(timed));
}

app.post("/api/design", (req, res) => {
  const diagnostic = typeof req.body?.diagnostic === "string" ? req.body.diagnostic.trim() : "";
  if (diagnostic) {
    if (diagnostic === "slow") {
      res.status(200);
      res.setHeader("content-type", NDJSON_CONTENT_TYPE);
      res.setHeader("cache-control", "no-store");
      res.write(JSON.stringify({ keepalive: true }) + "\n");
      const timer = setInterval(() => {
        res.write(JSON.stringify({ keepalive: true }) + "\n");
      }, 2000);
      void fulfillDesign(req.body, clientIp(req))
        .then((result) => {
          const body = result.body && typeof result.body === "object" ? result.body : { error: "Diagnostic failed." };
          res.end(JSON.stringify(stampResponseBytes(body)) + "\n");
        })
        .catch(() => {
          res.end(JSON.stringify({ error: "Diagnostic failed.", diagnostic: "slow" }) + "\n");
        })
        .finally(() => clearInterval(timer));
      return;
    }
    void fulfillDesign(req.body, clientIp(req)).then((result) => {
      sendDesign(res, result.status, (result.body && typeof result.body === "object" ? result.body : { error: "Diagnostic failed." }) as Record<string, unknown>);
    });
    return;
  }
  const jobId = typeof req.body?.jobId === "string" ? req.body.jobId.trim() : "";
  if (jobId) {
    const job = readJob(jobId);
    sendDesign(res, job.status, job.body as Record<string, unknown>);
    return;
  }
  rateLimit(req, res, () => {
    const prompt = cleanPrompt(req.body?.prompt);
    if (!prompt) {
      sendDesign(res, 400, { error: "Describe the piece you want, then press Design." });
      return;
    }
    if (!modelConfigured()) {
      const missing = keyMissingError();
      sendDesign(res, missing.status, { error: missing.message, code: missing.code });
      return;
    }
    const id = beginDesignJob(prompt, quantityOf(req.body?.quantity));
    sendDesign(res, 202, { jobId: id, status: "pending" });
  });
});

app.post("/api/jobs", (req, res) => {
  const jobId = typeof req.body?.jobId === "string" ? req.body.jobId.trim() : "";
  const job = readJob(jobId);
  res.status(job.status).json(job.body);
});

app.get("/api/jobs/:id", (req, res) => {
  const job = readJob(String(req.params.id || ""));
  res.status(job.status).json(job.body);
});

app.post("/api/revise", rateLimit, async (req, res) => {
  const jobId = typeof req.body?.jobId === "string" ? req.body.jobId.trim() : "";
  if (jobId) {
    const job = readJob(jobId);
    res.status(job.status).json(job.body);
    return;
  }
  const started = await beginReviseJob(req.body);
  if ("failure" in started) {
    res.status(started.failure.status).json(started.failure.body);
    return;
  }
  res.status(202).json({ jobId: started.jobId, status: "pending" });
});

app.post("/api/rebuild", async (req, res) => {
  const result = await fulfillRebuild(req.body);
  res.status(result.status).json(result.body);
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
