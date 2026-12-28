import { isMaterialId } from "./engine/materials";
import type { BuiltMesh, ColorSpec, DesignResult, DfmCheck, GeometryRecipe } from "./engine/types";
import { textOf } from "./text";

export interface ApiDesign extends Omit<DesignResult, "mesh" | "requestedRecipe"> {
  mesh: BuiltMesh;
  requestedRecipe: GeometryRecipe | null;
}

export type DesignRead = { ok: true; design: ApiDesign } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isVec3(value: unknown): value is [number, number, number] {
  return Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every(isFiniteNumber);
}

function isColor(value: unknown): value is ColorSpec {
  return isRecord(value) && typeof value.hex === "string" && /^#?[0-9a-fA-F]{3,8}$/.test(value.hex);
}

function readChecks(value: unknown): DfmCheck[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap((item, index): DfmCheck[] => {
    if (!item || typeof item !== "object") {
      const detail = textOf(item, "");
      return detail ? [{ id: "check-" + index, label: "Note", status: "warn", detail }] : [];
    }
    const obj = item as Record<string, unknown>;
    const detail = textOf(obj.detail ?? obj.message ?? obj, "");
    if (!detail) return [];
    const status = obj.status === "pass" || obj.status === "fail" || obj.status === "warn" ? obj.status : "warn";
    return [{
      id: textOf(obj.id ?? obj.code, "check-" + index).slice(0, 48),
      label: (typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : "Note").slice(0, 80),
      status,
      detail: detail.slice(0, 320),
    }];
  });
}

function readRecipe(value: unknown): GeometryRecipe | null {
  if (!isRecord(value)) return null;
  if (typeof value.material !== "string" || !isMaterialId(value.material)) return null;
  if (!isColor(value.color)) return null;
  if (typeof value.process !== "string") return null;
  const recipe = value as unknown as GeometryRecipe;
  const highlights = Array.isArray(value.highlights)
    ? value.highlights.map((item) => textOf(item, "")).filter(Boolean).slice(0, 8)
    : [];
  return {
    ...recipe,
    title: textOf(value.title, "Custom outdoor piece").slice(0, 90),
    summary: textOf(value.summary, "A custom piece designed from your description.").slice(0, 280),
    howItWorks: textOf(value.howItWorks, "Made to the shape and features you described.").slice(0, 320),
    durability: textOf(value.durability, "").slice(0, 240),
    highlights,
    color: {
      name: textOf(value.color.name, "Custom").slice(0, 40),
      hex: value.color.hex,
    },
  };
}

function readMesh(value: unknown): BuiltMesh | null {
  if (!isRecord(value) || !Array.isArray(value.triangles) || !Array.isArray(value.parts)) return null;
  if (!isRecord(value.bounds) || !isVec3(value.bounds.min) || !isVec3(value.bounds.max)) return null;
  for (const part of value.parts) {
    if (!isRecord(part) || typeof part.id !== "string" || typeof part.name !== "string") return null;
  }
  for (const tri of value.triangles) {
    if (!isRecord(tri) || typeof tri.partId !== "string") return null;
    if (!isVec3(tri.a) || !isVec3(tri.b) || !isVec3(tri.c)) return null;
  }
  return value as unknown as BuiltMesh;
}

export function readDesignResult(payload: unknown): DesignRead {
  if (!isRecord(payload)) {
    return { ok: false, error: "The design server returned a result the studio could not display." };
  }
  const recipe = readRecipe(payload.recipe);
  if (!recipe) {
    return { ok: false, error: "The design result was missing a usable title, material, color, or description." };
  }
  const mesh = readMesh(payload.mesh);
  if (!mesh) {
    return { ok: false, error: "The design result was missing a usable 3D mesh." };
  }
  if (!isRecord(payload.quote) || !isFiniteNumber(payload.quote.total) || !isFiniteNumber(payload.quote.unitPrice) || !isFiniteNumber(payload.quote.quantity) || !isFiniteNumber(payload.quote.shipping) || typeof payload.quote.leadTime !== "string") {
    return { ok: false, error: "The design result was missing a usable quote." };
  }
  if (!isRecord(payload.dimensionsMm) || !isFiniteNumber(payload.dimensionsMm.length) || !isFiniteNumber(payload.dimensionsMm.width) || !isFiniteNumber(payload.dimensionsMm.height)) {
    return { ok: false, error: "The design result was missing usable dimensions." };
  }
  if (!isFiniteNumber(payload.weightGrams)) {
    return { ok: false, error: "The design result was missing a usable weight." };
  }
  if (typeof payload.fileName !== "string" || (payload.fileKind !== "STL" && payload.fileKind !== "DXF") || typeof payload.fileText !== "string") {
    return { ok: false, error: "The design result was missing a downloadable geometry file." };
  }
  const manufacturing = isRecord(payload.manufacturing)
    ? {
        ok: payload.manufacturing.ok === true,
        checks: readChecks(payload.manufacturing.checks),
        adjustments: Array.isArray(payload.manufacturing.adjustments)
          ? payload.manufacturing.adjustments.map((item) => textOf(item, "")).filter(Boolean).slice(0, 8)
          : [],
        closestNote: textOf(payload.manufacturing.closestNote, "") || null,
      }
    : { ok: true, checks: [], adjustments: [], closestNote: null };

  return {
    ok: true,
    design: {
      recipe,
      mesh,
      manufacturing: manufacturing as ApiDesign["manufacturing"],
      quote: payload.quote as unknown as ApiDesign["quote"],
      weightGrams: payload.weightGrams,
      dimensionsMm: {
        length: payload.dimensionsMm.length,
        width: payload.dimensionsMm.width,
        height: payload.dimensionsMm.height,
      },
      fileName: payload.fileName,
      fileKind: payload.fileKind,
      fileText: payload.fileText,
      requestedRecipe: isRecord(payload.requestedRecipe) ? (payload.requestedRecipe as unknown as GeometryRecipe) : null,
      modelUsed: payload.modelUsed === true,
    },
  };
}
