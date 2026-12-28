export function textOf(value: unknown, fallback = ""): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || fallback;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const joined = value.map((item) => textOf(item, "")).filter(Boolean).join(" ");
    return joined || fallback;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if ("message" in record) {
      const message = textOf(record.message, "");
      if (message) return message;
    }
    if ("error" in record) {
      const error = textOf(record.error, "");
      if (error) return error;
    }
    if ("detail" in record) {
      const detail = textOf(record.detail, "");
      if (detail) return detail;
    }
    try {
      const json = JSON.stringify(value);
      if (!json || json === "{}") return fallback;
      return json.length > 240 ? json.slice(0, 240) : json;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function errorText(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return textOf(payload, fallback);
  const record = payload as Record<string, unknown>;
  if ("error" in record) {
    const error = textOf(record.error, "");
    if (error) return error;
  }
  if ("message" in record) {
    const message = textOf(record.message, "");
    if (message) return message;
  }
  return fallback;
}
