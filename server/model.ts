import { DESIGN_SYSTEM_PROMPT, EDIT_SYSTEM_PROMPT } from "./prompt.js";
import { DESIGN_JSON_SCHEMA } from "./schema.js";
import { validateRecipe } from "../src/engine/validate.js";
import type { GeometryRecipe } from "../src/engine/types.js";
import {
  claudeRejectedError,
  claudeResponseInvalidError,
  DesignError,
  keyMissingError,
  timeoutError,
} from "./errors.js";
import { textOf } from "../src/text.js";
import { DESIGN_DEADLINE_MS, minClaudeRetryMs, type DesignClock } from "./budget.js";

const MODEL_ID = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6";
const API_VERSION = process.env.ANTHROPIC_VERSION || "2023-06-01";

export function modelConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim());
}

function apiBase(): string {
  return process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com";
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
  if (start < 0 || end <= start) throw claudeResponseInvalidError();
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw claudeResponseInvalidError();
  }
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const texts = content
    .filter((block): block is { type?: string; text?: string } => Boolean(block) && typeof block === "object")
    .filter((block) => (block.type === "text" || !block.type) && typeof block.text === "string")
    .map((block) => block.text as string);
  return texts.join("\n").trim();
}

function callBudgetMs(clock?: DesignClock): number {
  if (!clock) return DESIGN_DEADLINE_MS;
  const remaining = clock.remaining();
  if (remaining < 50) {
    throw timeoutError("The design request ran out of time before Claude could finish.");
  }
  return remaining;
}

async function requestModel(
  system: string,
  user: string,
  structured: boolean,
  clock?: DesignClock,
  maxTokens = 12000,
): Promise<Response> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw keyMissingError();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), callBudgetMs(clock));
  try {
    return await fetch(apiBase() + "/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": API_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL_ID,
        max_tokens: maxTokens,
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
  } catch (error) {
    if (error instanceof DesignError) throw error;
    if (error instanceof Error && (error.name === "AbortError" || /aborted/i.test(error.message))) {
      throw timeoutError("The design request ran out of time before Claude could finish.");
    }
    throw claudeRejectedError(0);
  } finally {
    clearTimeout(timer);
  }
}

async function complete(system: string, user: string, clock?: DesignClock): Promise<string> {
  let response = await requestModel(system, user, true, clock);
  if (response.status === 400) {
    if (clock && clock.remaining() < minClaudeRetryMs()) {
      throw claudeRejectedError(
        400,
        "Claude rejected the structured design request (HTTP 400), and there was not enough time left to retry.",
      );
    }
    console.error("Claude structured output was rejected with HTTP 400; retrying as plain JSON.");
    response = await requestModel(
      system + "\nReturn only one JSON object. Do not wrap it in markdown.",
      user,
      false,
      clock,
    );
  }
  if (!response.ok) {
    console.error("Claude request failed with HTTP " + response.status);
    throw claudeRejectedError(response.status);
  }
  let payload: { content?: unknown };
  try {
    payload = (await response.json()) as { content?: unknown };
  } catch {
    throw claudeResponseInvalidError();
  }
  const content = textFromContent(payload.content);
  if (!content) throw claudeResponseInvalidError();
  return content;
}

function parseEnvelope(raw: unknown, sourcePrompt: string): ModelEnvelope {
  try {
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
      manufacturingNotes: textOf(obj.manufacturingNotes, ""),
      closestBuildable: closest,
    };
  } catch (error) {
    if (error instanceof DesignError) throw error;
    throw claudeResponseInvalidError();
  }
}

export function designModelId(): string {
  return MODEL_ID;
}

export async function pingClaude(clock?: DesignClock): Promise<{ httpStatus: number; text: string }> {
  const response = await requestModel("Reply with the single word ok.", "ping", false, clock, 16);
  if (!response.ok) {
    throw claudeRejectedError(response.status);
  }
  let payload: { content?: unknown };
  try {
    payload = (await response.json()) as { content?: unknown };
  } catch {
    throw claudeResponseInvalidError();
  }
  return { httpStatus: response.status, text: textFromContent(payload.content).slice(0, 80) };
}

export async function designFromPrompt(prompt: string, clock?: DesignClock): Promise<ModelEnvelope> {
  const user =
    "Customer request:\n" +
    prompt +
    "\n\nInvent a new geometry recipe for this exact request. Do not substitute a preset product.";
  try {
    const text = await complete(DESIGN_SYSTEM_PROMPT, user, clock);
    return parseEnvelope(extractJson(text), prompt);
  } catch (error) {
    if (error instanceof DesignError && (error.code === "KEY_MISSING" || error.code === "TIMEOUT" || error.code === "CLAUDE_REJECTED")) {
      throw error;
    }
    if (clock && clock.remaining() < minClaudeRetryMs()) {
      throw claudeResponseInvalidError(
        "Claude's reply was not a usable design, and there was not enough time left to ask again.",
      );
    }
    const retry = await complete(
      DESIGN_SYSTEM_PROMPT,
      user + "\n\nYour previous reply was invalid. Return valid JSON only.",
      clock,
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
