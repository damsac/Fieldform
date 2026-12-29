import { expandCompactRecipe } from "./compact.js";
import { MATERIAL_MAP, defaultMaterialForProcess, isMaterialId, materialsForRecipe } from "./materials.js";
import { textOf } from "../text.js";
import type {
  AdditiveOp,
  Axis,
  ColorSpec,
  CutOp,
  Face,
  GeometryRecipe,
  HoleSpec,
  MaterialId,
  ProcessId,
  RecipePart,
  Vec2,
  Vec3,
} from "./types.js";

const PROCESSES: ProcessId[] = ["print", "cnc", "sheet", "mold", "sew"];
const AXES: Axis[] = ["x", "y", "z"];
const FACES: Face[] = ["+x", "-x", "+y", "-y", "+z", "-z"];

function num(value: unknown, fallback: number, min?: number, max?: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  let out = n;
  if (min !== undefined) out = Math.max(min, out);
  if (max !== undefined) out = Math.min(max, out);
  return out;
}

function str(value: unknown, fallback: string, max = 240): string {
  const text = textOf(value, "").trim();
  if (!text) return fallback;
  return text.slice(0, max);
}

function vec2(value: unknown, fallback: Vec2 = [0, 0]): Vec2 {
  if (!Array.isArray(value) || value.length < 2) return fallback;
  return [num(value[0], fallback[0]), num(value[1], fallback[1])];
}

function vec3(value: unknown, fallback: Vec3 = [0, 0, 0]): Vec3 {
  if (!Array.isArray(value) || value.length < 3) return fallback;
  return [num(value[0], fallback[0]), num(value[1], fallback[1]), num(value[2], fallback[2])];
}

function hex(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const raw = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return "#" + raw;
  return fallback;
}

function color(value: unknown, fallback: ColorSpec): ColorSpec {
  if (!value || typeof value !== "object") return fallback;
  const obj = value as Record<string, unknown>;
  return {
    name: str(obj.name, fallback.name, 40),
    hex: hex(obj.hex, fallback.hex),
  };
}

function axis(value: unknown, fallback: Axis = "z"): Axis {
  return AXES.includes(value as Axis) ? (value as Axis) : fallback;
}

function face(value: unknown, fallback: Face = "+y"): Face {
  return FACES.includes(value as Face) ? (value as Face) : fallback;
}

function profile(value: unknown): Vec2[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 80)
    .map((pt) => vec2(pt))
    .filter((pt) => Number.isFinite(pt[0]) && Number.isFinite(pt[1]));
}

function holes(value: unknown): HoleSpec[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 24).map((hole) => {
    const obj = (hole ?? {}) as Record<string, unknown>;
    return {
      at: vec2(obj.at),
      diameter: obj.diameter !== undefined ? num(obj.diameter, 6, 1, 200) : undefined,
      length: obj.length !== undefined ? num(obj.length, 16, 2, 400) : undefined,
      width: obj.width !== undefined ? num(obj.width, 6, 1, 80) : undefined,
    };
  });
}

function additive(raw: unknown): AdditiveOp | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const op = str(obj.op ?? obj.kind, "", 32);
  switch (op) {
    case "box":
      return {
        op: "box",
        size: vec3(obj.size, [40, 40, 40]),
        at: obj.at ? vec3(obj.at) : undefined,
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
        round: obj.round !== undefined ? num(obj.round, 0, 0, 80) : undefined,
      };
    case "hollowBox":
      return {
        op: "hollowBox",
        size: vec3(obj.size, [80, 60, 40]),
        wall: num(obj.wall, 4, 0.6, 60),
        at: obj.at ? vec3(obj.at) : undefined,
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
        round: obj.round !== undefined ? num(obj.round, 0, 0, 80) : undefined,
        open: obj.open === "none" || FACES.includes(obj.open as Face) ? (obj.open as Face | "none") : "none",
      };
    case "cylinder":
      return {
        op: "cylinder",
        radius: num(obj.radius, 10, 0.6, 400),
        height: num(obj.height, 20, 0.6, 1600),
        at: obj.at ? vec3(obj.at) : undefined,
        axis: axis(obj.axis),
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
        radiusTop: obj.radiusTop !== undefined ? num(obj.radiusTop, 10, 0, 400) : undefined,
      };
    case "sphere":
      return { op: "sphere", radius: num(obj.radius, 12, 0.6, 400), at: obj.at ? vec3(obj.at) : undefined };
    case "extrude": {
      const pts = profile(obj.profile);
      if (pts.length < 3) return null;
      const holeRings = Array.isArray(obj.holes) ? obj.holes.map((ring) => profile(ring)).filter((ring) => ring.length >= 3) : undefined;
      return {
        op: "extrude",
        profile: pts,
        height: num(obj.height, 8, 0.4, 400),
        at: obj.at ? vec3(obj.at) : undefined,
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
        holes: holeRings,
      };
    }
    case "revolve": {
      const pts = profile(obj.profile);
      if (pts.length < 2) return null;
      return {
        op: "revolve",
        profile: pts,
        at: obj.at ? vec3(obj.at) : undefined,
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
        degrees: obj.degrees !== undefined ? num(obj.degrees, 360, 10, 360) : 360,
      };
    }
    case "tube": {
      const path = Array.isArray(obj.path) ? obj.path.slice(0, 40).map((pt) => vec3(pt)) : [];
      if (path.length < 2) return null;
      return { op: "tube", path, radius: num(obj.radius, 4, 0.6, 80) };
    }
    case "panel":
      return {
        op: "panel",
        size: obj.size ? vec2(obj.size, [80, 40]) : undefined,
        thickness: num(obj.thickness, 4, 0.4, 40),
        at: obj.at ? vec3(obj.at) : undefined,
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
        outline: obj.outline ? profile(obj.outline) : undefined,
        holes: holes(obj.holes),
      };
    case "fold":
      return {
        op: "fold",
        size: vec2(obj.size, [80, 40]),
        thickness: num(obj.thickness, 3, 0.4, 24),
        angleDeg: num(obj.angleDeg, 90, 5, 175),
        at: obj.at ? vec3(obj.at) : undefined,
        axis: axis(obj.axis, "x"),
      };
    case "curve": {
      const pts = profile(obj.profile);
      const path = Array.isArray(obj.path) ? obj.path.slice(0, 40).map((pt) => vec3(pt)) : [];
      if (pts.length < 3 || path.length < 2) return null;
      return { op: "curve", profile: pts, path };
    }
    case "curvedArm":
      return {
        op: "curvedArm",
        length: num(obj.length, 180, 20, 800),
        width: num(obj.width, 28, 6, 120),
        thickness: num(obj.thickness, 16, 2, 40),
        rise: obj.rise !== undefined ? num(obj.rise, 36, 0, 200) : 36,
        at: obj.at ? vec3(obj.at) : undefined,
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
      };
    case "hinge":
      return {
        op: "hinge",
        length: num(obj.length, 40, 8, 800),
        radius: obj.radius !== undefined ? num(obj.radius, 5, 1.5, 20) : 5,
        at: obj.at ? vec3(obj.at) : undefined,
        axis: axis(obj.axis, "x"),
      };
    case "drawer":
      return {
        op: "drawer",
        size: vec3(obj.size, [220, 280, 90]),
        at: obj.at ? vec3(obj.at) : undefined,
        pullOut: obj.pullOut !== undefined ? num(obj.pullOut, 90, 0, 400) : 90,
        wall: obj.wall !== undefined ? num(obj.wall, 8, 2, 24) : 8,
      };
    case "handle":
      return {
        op: "handle",
        size: obj.size ? vec3(obj.size, [90, 16, 18]) : undefined,
        at: obj.at ? vec3(obj.at) : undefined,
        rotate: obj.rotate ? vec3(obj.rotate) : undefined,
      };
    case "latch":
      return {
        op: "latch",
        at: obj.at ? vec3(obj.at) : undefined,
        size: obj.size ? vec3(obj.size, [28, 12, 70]) : undefined,
      };
    case "strap": {
      const path = Array.isArray(obj.path) ? obj.path.slice(0, 20).map((pt) => vec3(pt)) : [];
      if (path.length < 2) return null;
      return {
        op: "strap",
        path,
        width: num(obj.width, 18, 4, 60),
        thickness: obj.thickness !== undefined ? num(obj.thickness, 3, 1, 10) : 3,
      };
    }
    case "pocket":
      return { op: "pocket", size: vec3(obj.size, [80, 18, 70]), at: obj.at ? vec3(obj.at) : undefined };
    case "rollTop":
      return { op: "rollTop", size: vec3(obj.size, [180, 40, 36]), at: obj.at ? vec3(obj.at) : undefined };
    case "engrave":
      return {
        op: "engrave",
        motif: str(obj.motif, "mountain", 40),
        face: face(obj.face),
        at: obj.at ? vec3(obj.at) : undefined,
        size: obj.size ? vec2(obj.size, [180, 70]) : undefined,
        depth: obj.depth !== undefined ? num(obj.depth, 3, 0.6, 12) : 3,
        profile: obj.profile ? profile(obj.profile) : undefined,
      };
    default:
      return null;
  }
}

function cut(raw: unknown): CutOp | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const op = str(obj.op ?? obj.kind, "", 32);
  if (op === "hole") {
    return {
      op: "hole",
      diameter: num(obj.diameter, 6, 1, 200),
      depth: obj.depth !== undefined ? num(obj.depth, 20, 1, 1600) : undefined,
      at: vec3(obj.at),
      axis: axis(obj.axis),
    };
  }
  if (op === "slot") {
    return {
      op: "slot",
      length: num(obj.length, 18, 3, 400),
      width: num(obj.width, 6, 1, 80),
      depth: obj.depth !== undefined ? num(obj.depth, 12, 1, 400) : undefined,
      at: vec3(obj.at),
      axis: axis(obj.axis),
      rotateDeg: obj.rotateDeg !== undefined ? num(obj.rotateDeg, 0, -180, 180) : 0,
    };
  }
  if (op === "cut") {
    const solid = additive(obj.solid ?? obj);
    if (!solid || solid.op === "engrave") return null;
    return { op: "cut", solid };
  }
  const asSolid = additive(raw);
  if (asSolid && asSolid.op !== "engrave") return { op: "cut", solid: asSolid };
  return null;
}

function partId(value: unknown, index: number): string {
  const raw = str(value, "part-" + (index + 1), 48)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return raw || "part-" + (index + 1);
}

function parsePart(raw: unknown, index: number): RecipePart | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const solidsRaw = Array.isArray(obj.solids) ? obj.solids : Array.isArray(obj.ops) ? obj.ops : [];
  const solids = solidsRaw.map(additive).filter((item): item is AdditiveOp => item !== null).slice(0, 40);
  const cuts = (Array.isArray(obj.cuts) ? obj.cuts : [])
    .map(cut)
    .filter((item): item is CutOp => item !== null)
    .slice(0, 40);
  if (solids.length === 0) return null;
  const material = typeof obj.material === "string" && isMaterialId(obj.material) ? obj.material : undefined;
  return {
    id: partId(obj.id, index),
    name: str(obj.name, "Part " + (index + 1), 60),
    color: obj.color ? color(obj.color, { name: "Custom", hex: "#888888" }) : undefined,
    material,
    solids,
    cuts,
  };
}

function processOf(value: unknown, material: MaterialId): ProcessId {
  if (PROCESSES.includes(value as ProcessId)) return value as ProcessId;
  return MATERIAL_MAP[material].process;
}

export function validateRecipe(raw: unknown, sourcePrompt: string): GeometryRecipe {
  if (!raw || typeof raw !== "object") {
    throw new Error("The model did not return a geometry recipe.");
  }
  const expanded = expandCompactRecipe(raw);
  const obj = (expanded && typeof expanded === "object" ? expanded : raw) as Record<string, unknown>;
  const recipeObj = (obj.recipe && typeof obj.recipe === "object" ? obj.recipe : obj) as Record<string, unknown>;
  const materialGuess =
    typeof recipeObj.material === "string" && isMaterialId(recipeObj.material)
      ? recipeObj.material
      : defaultMaterialForProcess(PROCESSES.includes(recipeObj.process as ProcessId) ? (recipeObj.process as ProcessId) : "print").id;
  const process = processOf(recipeObj.process, materialGuess);
  const material = isMaterialId(String(recipeObj.material))
    ? (recipeObj.material as MaterialId)
    : defaultMaterialForProcess(process).id;
  const spec = MATERIAL_MAP[material];
  const parts = (Array.isArray(recipeObj.parts) ? recipeObj.parts : [])
    .map(parsePart)
    .filter((item): item is RecipePart => item !== null)
    .slice(0, 24);
  if (parts.length === 0) {
    throw new Error("The recipe did not include any buildable parts.");
  }
  const defaultColor = spec.colors[0];
  const features = Array.isArray(recipeObj.features)
    ? recipeObj.features.map((item) => str(item, "", 120)).filter(Boolean).slice(0, 12)
    : [];
  const highlights = Array.isArray(recipeObj.highlights)
    ? recipeObj.highlights.map((item) => str(item, "", 220)).filter(Boolean).slice(0, 8)
    : [];
  const requestedMaterials = Array.isArray(recipeObj.materials)
    ? recipeObj.materials.filter((item): item is MaterialId => typeof item === "string" && isMaterialId(item))
    : [];
  const processId = spec.processes.includes(process) ? process : spec.process;
  return {
    version: 1,
    title: str(recipeObj.title, "Custom outdoor piece", 90),
    summary: str(recipeObj.summary, "A custom piece designed from your description.", 280),
    sourcePrompt,
    process: processId,
    material,
    materials: materialsForRecipe({ material, process: processId, materials: requestedMaterials }).map((item) => item.id),
    color: color(recipeObj.color, defaultColor),
    wallMm: num(recipeObj.wallMm, spec.minWallMm, 0.4, 80),
    parts,
    features,
    highlights,
    howItWorks: str(recipeObj.howItWorks, "Made to the shape and features you described.", 320),
    durability: str(recipeObj.durability, spec.durability, 240),
    exportKind: spec.fileKind,
  };
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "custom-piece";
}
