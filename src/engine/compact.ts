const RECIPE_KEYS: Record<string, string> = {
  t: "title",
  s: "summary",
  p: "process",
  m: "material",
  mats: "materials",
  c: "color",
  w: "wallMm",
  f: "features",
  h: "highlights",
  how: "howItWorks",
  d: "durability",
};

const PART_KEYS: Record<string, string> = {
  n: "name",
  c: "color",
  m: "material",
};

const OP_KEYS: Record<string, string> = {
  o: "op",
  sz: "size",
  rot: "rotate",
  r: "round",
  rad: "radius",
  rt: "radiusTop",
  ht: "height",
  ax: "axis",
  pr: "profile",
  deg: "degrees",
  th: "thickness",
  out: "outline",
  ang: "angleDeg",
  len: "length",
  wid: "width",
  pull: "pullOut",
  mot: "motif",
  dep: "depth",
  dia: "diameter",
};

function rename(value: unknown, keys: Record<string, string>): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const input = value as Record<string, unknown>;
  const output: Record<string, unknown> = { ...input };
  for (const [shortKey, longKey] of Object.entries(keys)) {
    if (output[longKey] === undefined && input[shortKey] !== undefined) output[longKey] = input[shortKey];
  }
  return output;
}

function expandColor(value: unknown): unknown {
  if (Array.isArray(value) && value.length >= 2) return { name: value[0], hex: value[1] };
  if (!value || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  if (obj.name || obj.hex) return obj;
  if (obj.n || obj.h) return { name: obj.n, hex: obj.h };
  return value;
}

function expandOp(value: unknown): unknown {
  const renamed = rename(value, OP_KEYS);
  if (!renamed || typeof renamed !== "object" || Array.isArray(renamed)) return renamed;
  const obj = renamed as Record<string, unknown>;
  if (obj.solid) obj.solid = expandOp(obj.solid);
  return obj;
}

function expandPart(value: unknown): unknown {
  const renamed = rename(value, PART_KEYS);
  if (!renamed || typeof renamed !== "object" || Array.isArray(renamed)) return renamed;
  const obj = { ...(renamed as Record<string, unknown>) };
  if (obj.color) obj.color = expandColor(obj.color);
  if (Array.isArray(obj.solids)) obj.solids = obj.solids.map(expandOp);
  if (Array.isArray(obj.cuts)) obj.cuts = obj.cuts.map(expandOp);
  return obj;
}

export function expandCompactRecipe(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const source = raw as Record<string, unknown>;
  const recipeSource = source.recipe ?? source.r ?? source;
  const renamed = rename(recipeSource, RECIPE_KEYS);
  if (!renamed || typeof renamed !== "object" || Array.isArray(renamed)) return renamed;
  const recipe = { ...(renamed as Record<string, unknown>) };
  if (recipe.color) recipe.color = expandColor(recipe.color);
  if (Array.isArray(recipe.parts)) recipe.parts = recipe.parts.map(expandPart);
  return recipe;
}

export function expandCompactEnvelope(raw: unknown): Record<string, unknown> {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
  const recipe = obj.recipe ?? obj.r ?? obj;
  const closest = obj.closestBuildable ?? obj.c ?? null;
  return {
    ...obj,
    recipe: expandCompactRecipe(recipe),
    closestBuildable: closest ? expandCompactRecipe(closest) : null,
    manufacturable: obj.manufacturable ?? obj.ok,
    manufacturingNotes: obj.manufacturingNotes ?? obj.note ?? "",
  };
}
