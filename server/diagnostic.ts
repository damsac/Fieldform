import { realizeRecipe } from "../src/engine/design.js";
import { validateRecipe } from "../src/engine/validate.js";
import { createDesignClock, slowDiagnosticMs, type DesignClock } from "./budget.js";
import { keyMissingError, publicDesignError, type DesignTiming } from "./errors.js";
import { designModelId, modelConfigured, pingClaude } from "./model.js";

export type DiagnosticKind = "ping" | "geometry" | "claude" | "slow";

const DIAGNOSTIC_RECIPE = {
  version: 1,
  title: "Diagnostic box",
  summary: "A fixed box used only to check that geometry can build.",
  sourcePrompt: "diagnostic geometry",
  process: "print",
  material: "sls_nylon",
  color: { name: "Charcoal", hex: "#3A4048" },
  wallMm: 2,
  features: ["box"],
  highlights: ["Diagnostic geometry only."],
  howItWorks: "This box is a geometry check, not a customer design.",
  durability: "Printed nylon.",
  exportKind: "STL",
  parts: [{ id: "box", name: "Diagnostic box", solids: [{ op: "box", size: [40, 30, 20], at: [0, 0, 10] }] }],
};

export function diagnosticKind(value: unknown): DiagnosticKind | null {
  return value === "ping" || value === "geometry" || value === "claude" || value === "slow" ? value : null;
}

function timed(body: Record<string, unknown>, timing: DesignTiming): { status: number; body: Record<string, unknown> } {
  return { status: 200, body: { ...body, timing } };
}

export async function runDiagnostic(
  kind: DiagnosticKind,
  clock: DesignClock = createDesignClock(),
  seconds?: unknown,
): Promise<{
  status: number;
  body: Record<string, unknown>;
}> {
  if (kind === "ping") {
    return timed({ diagnostic: "ping", ok: true }, clock.snapshot());
  }

  if (kind === "slow") {
    const started = Date.now();
    await new Promise((resolve) => setTimeout(resolve, slowDiagnosticMs(seconds)));
    return timed({ diagnostic: "slow", ok: true, streamedMs: Date.now() - started }, clock.snapshot());
  }

  if (kind === "geometry") {
    const started = Date.now();
    try {
      const recipe = validateRecipe(DIAGNOSTIC_RECIPE, "diagnostic geometry");
      const result = await realizeRecipe(recipe, 1, false);
      clock.geometryMs += Date.now() - started;
      return timed(
        {
          diagnostic: "geometry",
          ok: true,
          triangles: result.mesh.triangles.length,
        },
        clock.snapshot(),
      );
    } catch (error) {
      clock.geometryMs += Date.now() - started;
      const failure = publicDesignError(error, clock.snapshot());
      return { status: failure.status, body: { ...failure.body, diagnostic: "geometry" } };
    }
  }

  if (!modelConfigured()) {
    const missing = keyMissingError();
    return {
      status: missing.status,
      body: { diagnostic: "claude", error: missing.message, code: missing.code, timing: clock.snapshot() },
    };
  }

  const started = Date.now();
  try {
    const reply = await pingClaude(clock);
    clock.claudeMs += Date.now() - started;
    return timed(
      {
        diagnostic: "claude",
        ok: true,
        model: designModelId(),
        httpStatus: reply.httpStatus,
        reply: reply.text,
      },
      clock.snapshot(),
    );
  } catch (error) {
    clock.claudeMs += Date.now() - started;
    const failure = publicDesignError(error, clock.snapshot());
    return { status: failure.status, body: { ...failure.body, diagnostic: "claude", timing: clock.snapshot() } };
  }
}
