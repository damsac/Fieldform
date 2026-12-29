import type { GeometryRecipe } from "../src/engine/types.js";
import {
  emptyTiming,
  geometryTooComplexError,
  geometryTooLargeError,
  responseTooLargeError,
  type DesignTiming,
} from "./errors.js";

export interface DesignClock {
  startedAt: number;
  deadlineMs: number;
  claudeMs: number;
  geometryMs: number;
  remaining(): number;
  snapshot(): DesignTiming;
}

export const FUNCTION_MAX_DURATION_S = 300;
export const DESIGN_DEADLINE_MS = 270_000;
export const MIN_CLAUDE_RETRY_MS = 8_000;
export const DESIGN_MAX_TOKENS = 8_000;
export const DESIGN_REPAIR_MAX_TOKENS = 8_000;
export const DESIGN_EFFORT = "medium";
export const SLOW_DIAGNOSTIC_MAX_MS = 290_000;
export const MIN_GEOMETRY_MS = 1_000;
export const MAX_DESIGN_PARTS = 16;
export const MAX_DESIGN_SOLIDS = 72;
export const MAX_TRIANGLES = 24_000;
export const MAX_RESPONSE_BYTES = 3_500_000;

function envNumber(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

export function designDeadlineMs(): number {
  return envNumber("DESIGN_DEADLINE_MS", DESIGN_DEADLINE_MS, 50, DESIGN_DEADLINE_MS);
}

export function minClaudeRetryMs(): number {
  return envNumber("DESIGN_MIN_RETRY_MS", MIN_CLAUDE_RETRY_MS, 0, DESIGN_DEADLINE_MS);
}

export function slowDiagnosticMs(seconds?: unknown): number {
  if (typeof seconds === "number" && Number.isFinite(seconds)) {
    return Math.min(SLOW_DIAGNOSTIC_MAX_MS, Math.max(1_000, Math.round(seconds * 1000)));
  }
  return envNumber("DESIGN_SLOW_MS", 45_000, 50, SLOW_DIAGNOSTIC_MAX_MS);
}

export function maxTriangles(): number {
  return envNumber("DESIGN_MAX_TRIANGLES", MAX_TRIANGLES, 1, 1_000_000);
}

export function maxResponseBytes(): number {
  return envNumber("DESIGN_MAX_RESPONSE_BYTES", MAX_RESPONSE_BYTES, 500, 4_000_000);
}

export function maxDesignSolids(): number {
  return envNumber("DESIGN_MAX_SOLIDS", MAX_DESIGN_SOLIDS, 1, 200);
}

export function createDesignClock(deadlineMs = designDeadlineMs()): DesignClock {
  const startedAt = Date.now();
  const clock: DesignClock = {
    startedAt,
    deadlineMs,
    claudeMs: 0,
    geometryMs: 0,
    remaining() {
      return Math.max(0, deadlineMs - (Date.now() - startedAt));
    },
    snapshot() {
      return {
        ...emptyTiming(),
        claudeMs: Math.max(0, Math.round(clock.claudeMs)),
        geometryMs: Math.max(0, Math.round(clock.geometryMs)),
      };
    },
  };
  return clock;
}

export function recipeLoad(recipe: GeometryRecipe): { parts: number; solids: number } {
  let solids = 0;
  for (const part of recipe.parts) {
    solids += part.solids.length + (part.cuts?.length ?? 0);
  }
  return { parts: recipe.parts.length, solids };
}

export function assertRecipeFits(recipe: GeometryRecipe): void {
  const load = recipeLoad(recipe);
  if (load.parts > MAX_DESIGN_PARTS || load.solids > maxDesignSolids()) {
    throw geometryTooComplexError(load.parts, load.solids);
  }
}

export function assertMeshFits(triangleCount: number): void {
  if (triangleCount > maxTriangles()) {
    throw geometryTooLargeError(triangleCount, maxTriangles());
  }
}

export function assertResponseFits(bytes: number): void {
  if (bytes > maxResponseBytes()) {
    throw responseTooLargeError(bytes, maxResponseBytes());
  }
}

export function stampResponseBytes(body: unknown): unknown {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const record = body as Record<string, unknown>;
  if (!record.timing || typeof record.timing !== "object" || Array.isArray(record.timing)) return body;
  const timing = { ...(record.timing as Record<string, unknown>) };
  let next: Record<string, unknown> = { ...record, timing: { ...timing, responseBytes: 0 } };
  for (let i = 0; i < 4; i++) {
    const bytes = Buffer.byteLength(JSON.stringify(next));
    if (bytes === (next.timing as DesignTiming).responseBytes) break;
    next = { ...record, timing: { ...timing, responseBytes: bytes } };
  }
  return next;
}

export async function withinDeadline<T>(clock: DesignClock, work: Promise<T>, message: string): Promise<T> {
  const remaining = clock.remaining();
  if (remaining < 1) throw new Error(message);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), remaining);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
