import { MATERIAL_MAP, defaultMaterialForProcess } from "./materials.js";
import { dimensionsOf } from "./build.js";
import type { BuiltMesh, DfmCheck, GeometryRecipe, ManufacturingReport } from "./types.js";

function cloneRecipe(recipe: GeometryRecipe): GeometryRecipe {
  return JSON.parse(JSON.stringify(recipe)) as GeometryRecipe;
}

function scaleRecipe(recipe: GeometryRecipe, factor: number): void {
  recipe.wallMm *= factor;
  for (const part of recipe.parts) {
    for (const solid of part.solids) {
      scaleSolid(solid as unknown as Record<string, unknown>, factor);
    }
    for (const cut of part.cuts ?? []) {
      if (cut.op === "hole") {
        cut.diameter *= factor;
        if (cut.depth) cut.depth *= factor;
        cut.at = [cut.at[0] * factor, cut.at[1] * factor, cut.at[2] * factor];
      } else if (cut.op === "slot") {
        cut.length *= factor;
        cut.width *= factor;
        if (cut.depth) cut.depth *= factor;
        cut.at = [cut.at[0] * factor, cut.at[1] * factor, cut.at[2] * factor];
      } else {
        scaleSolid(cut.solid as unknown as Record<string, unknown>, factor);
      }
    }
  }
}

function scaleSolid(solid: Record<string, unknown>, factor: number): void {
  const scaleVec = (value: unknown) =>
    Array.isArray(value) ? value.map((n) => (typeof n === "number" ? n * factor : n)) : value;
  if (solid.size) solid.size = scaleVec(solid.size);
  if (solid.at) solid.at = scaleVec(solid.at);
  if (typeof solid.radius === "number") solid.radius *= factor;
  if (typeof solid.height === "number") solid.height *= factor;
  if (typeof solid.wall === "number") solid.wall *= factor;
  if (typeof solid.thickness === "number") solid.thickness *= factor;
  if (typeof solid.length === "number") solid.length *= factor;
  if (typeof solid.width === "number") solid.width *= factor;
  if (typeof solid.depth === "number") solid.depth *= factor;
  if (typeof solid.round === "number") solid.round *= factor;
  if (typeof solid.rise === "number") solid.rise *= factor;
  if (typeof solid.pullOut === "number") solid.pullOut *= factor;
  if (Array.isArray(solid.profile)) {
    solid.profile = (solid.profile as number[][]).map((pt) => pt.map((n) => n * factor));
  }
  if (Array.isArray(solid.path)) {
    solid.path = (solid.path as number[][]).map((pt) => pt.map((n) => n * factor));
  }
  if (Array.isArray(solid.outline)) {
    solid.outline = (solid.outline as number[][]).map((pt) => pt.map((n) => n * factor));
  }
}

export function evaluateManufacturing(recipe: GeometryRecipe, mesh: BuiltMesh): ManufacturingReport {
  const material = MATERIAL_MAP[recipe.material];
  const checks: DfmCheck[] = [];
  const dims = dimensionsOf(mesh);
  const maxDim = Math.max(dims.length, dims.width, dims.height);

  if (!material.processes.includes(recipe.process)) {
    checks.push({
      id: "process",
      label: "Material and process fit",
      status: "fail",
      detail: material.name + " cannot be made with the " + recipe.process + " process.",
    });
  } else {
    checks.push({
      id: "process",
      label: "Material and process fit",
      status: "pass",
      detail: material.name + " is made by " + material.process + ".",
    });
  }

  if (recipe.wallMm < material.minWallMm) {
    checks.push({
      id: "wall",
      label: "Minimum wall thickness",
      status: "fail",
      detail: recipe.wallMm.toFixed(1) + " mm is below the " + material.minWallMm.toFixed(1) + " mm minimum for " + material.name + ".",
    });
  } else if (recipe.wallMm > material.maxWallMm) {
    checks.push({
      id: "wall",
      label: "Maximum wall thickness",
      status: "warn",
      detail: recipe.wallMm.toFixed(1) + " mm is thicker than typical " + material.name + " stock.",
    });
  } else {
    checks.push({
      id: "wall",
      label: "Wall thickness",
      status: "pass",
      detail: recipe.wallMm.toFixed(1) + " mm is within range for " + material.name + ".",
    });
  }

  if (maxDim > material.maxSizeMm) {
    checks.push({
      id: "size",
      label: "Maximum size",
      status: "fail",
      detail: Math.round(maxDim) + " mm exceeds the " + material.maxSizeMm + " mm " + material.process + " envelope.",
    });
  } else {
    checks.push({
      id: "size",
      label: "Maximum size",
      status: "pass",
      detail: Math.round(maxDim) + " mm fits the " + material.maxSizeMm + " mm shop envelope.",
    });
  }

  const processVerb =
    recipe.process === "print"
      ? "printed"
      : recipe.process === "cnc"
        ? "CNC cut"
        : recipe.process === "sheet"
          ? "cut from sheet"
          : recipe.process === "mold"
            ? "molded"
            : "sewn";
  checks.push({
    id: "route",
    label: "Manufacturing route",
    status: "pass",
    detail: "This piece can be " + processVerb + " as a " + material.name + " part.",
  });

  const ok = checks.every((check) => check.status !== "fail");
  return { ok, checks, adjustments: [], closestNote: null };
}

export function closestBuildable(recipe: GeometryRecipe, mesh: BuiltMesh): { recipe: GeometryRecipe; report: ManufacturingReport } {
  const next = cloneRecipe(recipe);
  const adjustments: string[] = [];
  let material = MATERIAL_MAP[next.material];

  if (!material.processes.includes(next.process)) {
    const replacement = defaultMaterialForProcess(next.process);
    adjustments.push(
      MATERIAL_MAP[next.material].name + " cannot use the " + next.process + " process, so the same design is specified in " + replacement.name + ".",
    );
    next.material = replacement.id;
    next.color = replacement.colors[0];
    next.exportKind = replacement.fileKind;
    material = replacement;
  }

  if (next.wallMm < material.minWallMm) {
    adjustments.push(
      "Walls were thickened from " + next.wallMm.toFixed(1) + " mm to " + material.minWallMm.toFixed(1) + " mm so the piece can be made.",
    );
    next.wallMm = material.minWallMm;
  }
  if (next.wallMm > material.maxWallMm) {
    adjustments.push("Walls were reduced to " + material.maxWallMm.toFixed(1) + " mm, the practical maximum for " + material.name + ".");
    next.wallMm = material.maxWallMm;
  }

  const dims = dimensionsOf(mesh);
  const maxDim = Math.max(dims.length, dims.width, dims.height);
  if (maxDim > material.maxSizeMm) {
    const factor = (material.maxSizeMm * 0.98) / maxDim;
    scaleRecipe(next, factor);
    adjustments.push(
      "The same design was scaled to " + Math.round(factor * 100) + "% so it fits the " + material.maxSizeMm + " mm shop envelope.",
    );
  }

  const report = evaluateManufacturing(next, mesh);
  report.adjustments = adjustments;
  report.closestNote =
    adjustments.length > 0
      ? "This is the closest buildable version of the same design. " + adjustments.join(" ")
      : null;
  report.ok = report.checks.every((check) => check.status !== "fail") || adjustments.length > 0;
  return { recipe: next, report };
}
