import { DESIGN_SYSTEM_PROMPT, EDIT_SYSTEM_PROMPT } from "./prompt.js";
import { DESIGN_JSON_SCHEMA } from "./schema.js";
import { expandCompactEnvelope } from "../src/engine/compact.js";
import { validateRecipe } from "../src/engine/validate.js";
import type { GeometryRecipe } from "../src/engine/types.js";
import {
  claudeRejectedError,
  claudeResponseInvalidError,
  DesignError,
  DESIGN_TIMEOUT_MESSAGE,
  keyMissingError,
  timeoutError,
} from "./errors.js";
import { textOf } from "../src/text.js";
import {
  DESIGN_DEADLINE_MS,
  DESIGN_EFFORT,
  DESIGN_MAX_TOKENS,
  DESIGN_REPAIR_MAX_TOKENS,
  minClaudeRetryMs,
  type DesignClock,
} from "./budget.js";
import { draftedPartCount, progressEvent, type ProgressFn } from "./progress.js";

const API_VERSION = process.env.ANTHROPIC_VERSION || "2023-06-01";

export function modelConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim());
}

function apiBase(): string {
  return process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com";
}

export function designModelId(): string {
  return process.env.ANTHROPIC_MODEL || "claude-sonnet-5-6";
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
  if (remaining < 50) throw timeoutError();
  return remaining;
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || /aborted/i.test(error.message));
}

function reportDraft(text: string, onProgress?: ProgressFn): void {
  if (!onProgress) return;
  const parts = draftedPartCount(text);
  onProgress(progressEvent(parts > 0 ? "Shaping parts" : "Reading your idea", parts));
}

async function readClaudeText(response: Response, onProgress?: ProgressFn): Promise<string> {
  const contentType = response.headers.get("content-type") || "";
  if (!/event-stream/i.test(contentType)) {
    let payload: { content?: unknown };
    try {
      payload = (await response.json()) as { content?: unknown };
    } catch {
      throw claudeResponseInvalidError();
    }
    const text = textFromContent(payload.content);
    reportDraft(text, onProgress);
    return text;
  }
  if (!response.body) throw claudeResponseInvalidError();
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let lastParts = -1;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      let event: { type?: string; delta?: { type?: string; text?: string }; error?: { message?: string } };
      try {
        event = JSON.parse(data) as typeof event;
      } catch {
        continue;
      }
      if (event.type === "error") throw claudeRejectedError(response.status || 502);
      if (event.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
        text += event.delta.text;
        const parts = draftedPartCount(text);
        if (parts !== lastParts) {
          lastParts = parts;
          reportDraft(text, onProgress);
        }
      }
    }
  }
  return text.trim();
}

async function requestModel(
  system: string,
  user: string,
  structured: boolean,
  clock: DesignClock | undefined,
  maxTokens: number,
  stream: boolean,
  onProgress?: ProgressFn,
): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw keyMissingError();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), callBudgetMs(clock));
  try {
    const response = await fetch(apiBase() + "/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": API_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: designModelId(),
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        stream,
        output_config: {
          effort: DESIGN_EFFORT,
          ...(structured
            ? {
                format: {
                  type: "json_schema",
                  schema: DESIGN_JSON_SCHEMA,
                },
              }
            : {}),
        },
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = claudeRejectedError(response.status);
      (error as DesignError & { retryable?: boolean }).retryable = response.status === 400;
      throw error;
    }
    const content = await readClaudeText(response, onProgress);
    if (!content) throw claudeResponseInvalidError();
    return content;
  } catch (error) {
    if (error instanceof DesignError) throw error;
    if (isAbort(error)) throw timeoutError();
    throw claudeRejectedError(0);
  } finally {
    clearTimeout(timer);
  }
}

async function complete(
  system: string,
  user: string,
  clock?: DesignClock,
  onProgress?: ProgressFn,
  maxTokens = DESIGN_MAX_TOKENS,
): Promise<string> {
  try {
    return await requestModel(system, user, true, clock, maxTokens, true, onProgress);
  } catch (error) {
    if (!(error instanceof DesignError) || error.code !== "CLAUDE_REJECTED" || error.httpStatus !== 400) throw error;
    if (clock && clock.remaining() < minClaudeRetryMs()) {
      throw claudeRejectedError(
        400,
        "Claude rejected the structured design request (HTTP 400), and there was not enough time left to retry.",
      );
    }
    console.error("Claude structured output was rejected with HTTP 400; retrying as plain JSON.");
    return await requestModel(
      system + "\nReturn only one JSON object. Do not wrap it in markdown.",
      user,
      false,
      clock,
      maxTokens,
      true,
      onProgress,
    );
  }
}

async function repairEnvelope(
  previous: string,
  sourcePrompt: string,
  clock?: DesignClock,
  onProgress?: ProgressFn,
): Promise<ModelEnvelope> {
  onProgress?.(progressEvent("Repairing the recipe", draftedPartCount(previous)));
  const repaired = await complete(
    "You repair Fieldform geometry recipes. Return only one valid JSON object. Do not wrap it in markdown. Keep the same design. Do not substitute a preset product.",
    "The previous reply was not a usable design recipe. Repair it into valid JSON for this request:\n" +
      sourcePrompt +
      "\n\nPrevious reply:\n" +
      previous.slice(0, 24_000),
    clock,
    onProgress,
    DESIGN_REPAIR_MAX_TOKENS,
  );
  return parseEnvelope(extractJson(repaired), sourcePrompt);
}

function parseEnvelope(raw: unknown, sourcePrompt: string): ModelEnvelope {
  try {
    const obj = expandCompactEnvelope(raw);
    const recipe = validateRecipe(obj.recipe, sourcePrompt);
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

export async function pingClaude(clock?: DesignClock): Promise<{ httpStatus: number; text: string }> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw keyMissingError();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), callBudgetMs(clock));
  try {
    const response = await fetch(apiBase() + "/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": API_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: designModelId(),
        max_tokens: 16,
        system: "Reply with the single word ok.",
        messages: [{ role: "user", content: "ping" }],
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw claudeRejectedError(response.status);
    let payload: { content?: unknown };
    try {
      payload = (await response.json()) as { content?: unknown };
    } catch {
      throw claudeResponseInvalidError();
    }
    return { httpStatus: response.status, text: textFromContent(payload.content).slice(0, 80) };
  } catch (error) {
    if (error instanceof DesignError) throw error;
    if (isAbort(error)) throw timeoutError();
    throw claudeRejectedError(0);
  } finally {
    clearTimeout(timer);
  }
}

export async function designFromPrompt(prompt: string, clock?: DesignClock, onProgress?: ProgressFn): Promise<ModelEnvelope> {
  const user =
    "Customer request:\n" +
    prompt +
    "\n\nInvent a new geometry recipe for this exact request. Do not substitute a preset product.";
  onProgress?.(progressEvent("Reading your idea", 0));
  let text = "";
  try {
    text = await complete(DESIGN_SYSTEM_PROMPT, user, clock, onProgress);
    return parseEnvelope(extractJson(text), prompt);
  } catch (error) {
    if (error instanceof DesignError && (error.code === "KEY_MISSING" || error.code === "TIMEOUT" || error.code === "CLAUDE_REJECTED")) {
      throw error;
    }
    if (clock && clock.remaining() < minClaudeRetryMs()) {
      throw claudeResponseInvalidError(
        "Claude's reply was not a usable design, and there was not enough time left to repair it.",
      );
    }
    return repairEnvelope(text || (error instanceof Error ? error.message : "invalid reply"), prompt, clock, onProgress);
  }
}

export async function reviseDesign(
  recipe: GeometryRecipe,
  instruction: string,
  partId?: string,
  partName?: string,
  clock?: DesignClock,
  onProgress?: ProgressFn,
): Promise<ModelEnvelope> {
  onProgress?.(progressEvent("Reading your idea", 0));
  const user = [
    "Current recipe:",
    JSON.stringify(recipe),
    "",
    partId
      ? "Selected part id: " + partId + (partName ? " (" + partName + ")" : "")
      : "No part selected. Apply this change to the whole design. The customer may ask for a large change, such as a new size, an added feature, or a version made for a different vehicle or use. Keep the same design identity unless the request clearly asks for a different piece.",
    "Customer change: " + instruction,
    partId
      ? "Modify the selected part unless the change clearly applies to the whole piece."
      : "Return a revised recipe for the whole piece.",
  ].join("\n");
  let text = "";
  try {
    text = await complete(EDIT_SYSTEM_PROMPT + "\n\n" + DESIGN_SYSTEM_PROMPT, user, clock, onProgress);
    return parseEnvelope(extractJson(text), recipe.sourcePrompt);
  } catch (error) {
    if (error instanceof DesignError && (error.code === "KEY_MISSING" || error.code === "TIMEOUT" || error.code === "CLAUDE_REJECTED")) {
      throw error;
    }
    if (clock && clock.remaining() < minClaudeRetryMs()) {
      throw claudeResponseInvalidError(
        "Claude's reply was not a usable design, and there was not enough time left to repair it.",
      );
    }
    return repairEnvelope(text || "invalid reply", recipe.sourcePrompt, clock, onProgress);
  }
}

export { DESIGN_TIMEOUT_MESSAGE };
