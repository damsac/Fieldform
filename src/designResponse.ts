const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity[0] === "#") {
      const hex = entity[1] === "x" || entity[1] === "X";
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0) return full;
      try {
        return String.fromCodePoint(code);
      } catch {
        return full;
      }
    }
    return HTML_ENTITIES[entity.toLowerCase()] ?? full;
  });
}

export function htmlTitleOf(raw: string): string | null {
  const match = raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return null;
  const title = decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim();
  return title || null;
}

export function looksLikeHtml(raw: string, contentType: string | null): boolean {
  if (contentType && /html/i.test(contentType)) return true;
  const start = raw.trim().slice(0, 32).toLowerCase();
  return start.startsWith("<!doctype html") || start.startsWith("<html");
}

export function nonJsonDesignNotice(status: number, contentType: string | null, raw: string): string {
  const type = contentType && contentType.trim() ? contentType.trim() : "(none)";
  const parts = [
    "POST /api/design returned a non-JSON body.",
    "HTTP " + status + ".",
    "Content-Type: " + type + ".",
  ];
  if (looksLikeHtml(raw, contentType)) {
    const title = htmlTitleOf(raw);
    parts.push(title ? "Title: " + title : "Title: (none)");
  }
  return parts.join(" ");
}

function parseJsonBody(raw: string): unknown | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall through to the brace slice used for JSON wrapped in extra text.
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function timingNotice(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  const source =
    record.timing && typeof record.timing === "object"
      ? (record.timing as Record<string, unknown>)
      : record.result && typeof record.result === "object" && (record.result as Record<string, unknown>).timing
        ? ((record.result as Record<string, unknown>).timing as Record<string, unknown>)
        : null;
  if (!source) return "";
  const claudeMs = Number(source.claudeMs);
  const geometryMs = Number(source.geometryMs);
  const responseBytes = Number(source.responseBytes);
  if (![claudeMs, geometryMs, responseBytes].every((value) => Number.isFinite(value))) return "";
  return (
    "Timing: Claude " +
    Math.round(claudeMs) +
    " ms, geometry " +
    Math.round(geometryMs) +
    " ms, response " +
    Math.round(responseBytes) +
    " bytes."
  );
}

export function designFailureNotice(payload: unknown, fallback: string, errorText: (payload: unknown, fallback: string) => string): string {
  const text = errorText(payload, fallback);
  const timing = timingNotice(payload);
  if (!timing || text.includes(timing)) return text;
  return text + " " + timing;
}

export async function readDesignPayload(response: Response): Promise<unknown> {
  const raw = await response.text();
  const contentType = response.headers.get("content-type");
  if (!looksLikeHtml(raw, contentType)) {
    const parsed = parseJsonBody(raw);
    if (parsed !== undefined) return parsed;
  }
  return { error: nonJsonDesignNotice(response.status, contentType, raw) };
}
