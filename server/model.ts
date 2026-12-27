import { DESIGN_SYSTEM_PROMPT, EDIT_SYSTEM_PROMPT } from "./prompt";
import { DESIGN_JSON_SCHEMA } from "./schema";
import { validateRecipe } from "../src/engine/validate";
import type { GeometryRecipe } from "../src/engine/types";

const MODEL_ID = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6";
const API_BASE = process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com";
const API_VERSION = process.env.ANTHROPIC_VERSION || "2026-10-21";

export const DESIGN_UNAVAILABLE = "Design is unavailable right now.";

export function modelConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim());
}

export class ModelUnavailableError extends Error {
  constructor() {
    super(DESIGN_UNAVAILABLE);
    this.name = "ModelUnavailableError";
  }
}

interface ModelEnvelope {
  recipe: GeometryRecipe;
  manufacturable: boolean;
  manufacturingNotes: string;
  closestBuildable: GeometryRecipe | null;
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fence ? fence[1] : trimmed;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return JSON.");
  return JSON.parse(raw.slice(start, end + 1));
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const texts = content
    .filter((block): block is { type?: string; text?: string } => Boolean(block) && typeof block === "object")
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string);
  return texts.join("\n").trim();
}

async function requestModel(system: string, user: string, structured: boolean): Promise<Response> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new ModelUnavailableError();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    return await fetch(API_BASE + "/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": API_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL_ID,
        max_tokens: 12000,
        system,
        messages: [{ role: "user", content: user }],
        ...(structured
          ? {
              output_config: {
                format: {
                  type: "json_schema",
                  schema: DESIGN_JSON_SCHEMA,
                },
              },
            }
          : {}),
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function complete(system: string, user: string): Promise<string> {
  let response = await requestModel(system, user, true);
  if (response.status === 400) {
    console.error("Claude structured output was rejected; retrying as plain JSON.");
    response = await requestModel(
      system + "\nReturn only one JSON object. Do not wrap it in markdown.",
      user,
      false,
    );
  }
  if (!response.ok) {
    console.error("Claude request failed with status " + response.status);
    throw new Error("The design model returned " + response.status + ".");
  }
  const payload = (await response.json()) as {
    content?: unknown;
    stop_reason?: string;
  };
  const content = textFromContent(payload.content);
  if (!content) throw new Error("The design model returned an empty response.");
  return content;
}

function parseEnvelope(raw: unknown, sourcePrompt: string): ModelEnvelope {
  const obj = (raw ?? {}) as Record<string, unknown>;
  const recipeSource = obj.recipe ?? obj;
  const recipe = validateRecipe(recipeSource, sourcePrompt);
  let closest: GeometryRecipe | null = null;
  if (obj.closestBuildable) {
    try {
      closest = validateRecipe(obj.closestBuildable, sourcePrompt);
    } catch {
      closest = null;
    }
  }
  return {
    recipe,
    manufacturable: obj.manufacturable !== false,
    manufacturingNotes: typeof obj.manufacturingNotes === "string" ? obj.manufacturingNotes : "",
    closestBuildable: closest,
  };
}

export async function designFromPrompt(prompt: string): Promise<ModelEnvelope> {
  const user =
    "Customer request:\n" +
    prompt +
    "\n\nInvent a new geometry recipe for this exact request. Do not substitute a preset product.";
  try {
    const text = await complete(DESIGN_SYSTEM_PROMPT, user);
    return parseEnvelope(extractJson(text), prompt);
  } catch (error) {
    if (error instanceof ModelUnavailableError) throw error;
    const retry = await complete(
      DESIGN_SYSTEM_PROMPT,
      user + "\n\nYour previous reply was invalid: " + (error instanceof Error ? error.message : "unknown error") + ". Return valid JSON only.",
    );
    return parseEnvelope(extractJson(retry), prompt);
  }
}

export async function reviseDesign(
  recipe: GeometryRecipe,
  instruction: string,
  partId?: string,
  partName?: string,
): Promise<ModelEnvelope> {
  const user = [
    "Current recipe:",
    JSON.stringify(recipe),
    "",
    partId ? "Selected part id: " + partId + (partName ? " (" + partName + ")" : "") : "No part selected; apply the change to the whole design.",
    "Customer change: " + instruction,
    "Modify the selected part unless the change clearly applies to the whole piece. Keep the same design identity.",
  ].join("\n");
  const text = await complete(EDIT_SYSTEM_PROMPT + "\n\n" + DESIGN_SYSTEM_PROMPT, user);
  return parseEnvelope(extractJson(text), recipe.sourcePrompt);
}
