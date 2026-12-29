import { buildMesh, dimensionsOf } from "./build.js";
import { exportDesign } from "./export.js";
import { closestBuildable, evaluateManufacturing } from "./manufacturing.js";
import { MATERIAL_MAP } from "./materials.js";
import { quoteDesign } from "./pricing.js";
import type { DesignResult, GeometryRecipe } from "./types.js";

export async function realizeRecipe(
  recipe: GeometryRecipe,
  quantity: 1 | 5 | 25,
  modelUsed: boolean,
): Promise<DesignResult> {
  let working = recipe;
  let mesh = await buildMesh(working);
  let manufacturing = evaluateManufacturing(working, mesh);
  let requestedRecipe: GeometryRecipe | undefined;

  if (!manufacturing.ok) {
    requestedRecipe = recipe;
    const closest = closestBuildable(working, mesh);
    working = closest.recipe;
    mesh = await buildMesh(working);
    manufacturing = evaluateManufacturing(working, mesh);
    manufacturing.adjustments = closest.report.adjustments;
    manufacturing.closestNote = closest.report.closestNote;
    manufacturing.ok = manufacturing.checks.every((check) => check.status !== "fail");
  }

  const exported = exportDesign(working, mesh);
  const dims = dimensionsOf(mesh);
  const material = MATERIAL_MAP[working.material];
  const weightGrams = (mesh.volumeMm3 / 1000) * material.densityGPerCm3;
  return {
    recipe: working,
    mesh,
    manufacturing,
    quote: quoteDesign(working, mesh.volumeMm3, quantity),
    weightGrams,
    dimensionsMm: dims,
    fileName: exported.name,
    fileKind: exported.kind,
    fileText: exported.text,
    requestedRecipe,
    modelUsed,
  };
}

export function publicDesign(result: DesignResult) {
  return {
    recipe: result.recipe,
    manufacturing: result.manufacturing,
    quote: result.quote,
    weightGrams: result.weightGrams,
    dimensionsMm: result.dimensionsMm,
    fileName: result.fileName,
    fileKind: result.fileKind,
    fileText: result.fileText,
    requestedRecipe: result.requestedRecipe ?? null,
    modelUsed: result.modelUsed,
    mesh: {
      triangles: result.mesh.triangles,
      volumeMm3: result.mesh.volumeMm3,
      bounds: result.mesh.bounds,
      parts: result.mesh.parts,
    },
  };
}
