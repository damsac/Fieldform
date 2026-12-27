import { DESIGN_SYSTEM_PROMPT, EDIT_SYSTEM_PROMPT } from "./prompt";
import { validateRecipe } from "../src/engine/validate";
import type { GeometryRecipe } from "../src/engine/types";

const MODEL_ID = process.env.XAI_MODEL || "grok-4.7";
const API_BASE = process.env.XAI_API_BASE || "https://api.x.ai/v1";

export function modelConfigured(): boolean {
  return Boolean(process.env.XAI_API_KEY && process.env.XAI_API_KEY.trim());
}

export class ModelUnavailableError extends Error {
  constructor() {
    super("Design needs the model. Set XAI_API_KEY on the server.");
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

async function complete(system: string, user: string): Promise<string> {
  const key = process.env.XAI_API_KEY?.trim();
  if (!key) throw new ModelUnavailableError();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  try {
    const response = await fetch(API_BASE + "/chat/completions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL_ID,
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error("The design model returned " + response.status + ". " + detail.slice(0, 240));
    }
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content) throw new Error("The design model returned an empty response.");
    return content;
  } finally {
    clearTimeout(timer);
  }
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
