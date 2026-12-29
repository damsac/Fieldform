import type { ColorSpec, MaterialId, ProcessId } from "./types.js";

export interface MaterialSpec {
  id: MaterialId;
  name: string;
  process: ProcessId;
  processes: ProcessId[];
  densityGPerCm3: number;
  minWallMm: number;
  maxWallMm: number;
  maxSizeMm: number;
  costPerCm3: number;
  setupFee: number;
  finishFee: number;
  leadTime: string;
  durability: string;
  colors: ColorSpec[];
  fileKind: "STL" | "DXF";
}

export const MATERIALS: MaterialSpec[] = [
  {
    id: "sls_nylon",
    name: "Matte Nylon",
    process: "print",
    processes: ["print"],
    densityGPerCm3: 1.01,
    minWallMm: 1.2,
    maxWallMm: 8,
    maxSizeMm: 320,
    costPerCm3: 0.42,
    setupFee: 18,
    finishFee: 8,
    leadTime: "5 to 8 business days",
    durability: "Bead-blasted PA12 nylon, tough and water-resistant.",
    colors: [
      { name: "Charcoal", hex: "#3A4048" },
      { name: "Glacier White", hex: "#EAECEF" },
      { name: "Sage Green", hex: "#5F7865" },
      { name: "Alpine Blue", hex: "#3B6E8C" },
    ],
    fileKind: "STL",
  },
  {
    id: "tpu",
    name: "Flexible TPU",
    process: "print",
    processes: ["print"],
    densityGPerCm3: 1.21,
    minWallMm: 1.6,
    maxWallMm: 10,
    maxSizeMm: 280,
    costPerCm3: 0.38,
    setupFee: 16,
    finishFee: 6,
    leadTime: "5 to 8 business days",
    durability: "95A TPU that flexes, grips, and shrugs off trail abuse.",
    colors: [
      { name: "Charcoal", hex: "#3A4048" },
      { name: "Burnt Orange", hex: "#C8643B" },
      { name: "Sage Green", hex: "#5F7865" },
    ],
    fileKind: "STL",
  },
  {
    id: "alu_5052",
    name: "Brushed Aluminum",
    process: "sheet",
    processes: ["sheet", "cnc"],
    densityGPerCm3: 2.68,
    minWallMm: 1.0,
    maxWallMm: 6,
    maxSizeMm: 1200,
    costPerCm3: 0.18,
    setupFee: 22,
    finishFee: 10,
    leadTime: "6 to 9 business days",
    durability: "5052 aluminum, naturally corrosion-resistant and light.",
    colors: [
      { name: "Raw Finish", hex: "#C4CCD4" },
      { name: "Matte Black", hex: "#383E46" },
      { name: "Bronze", hex: "#9A7C58" },
      { name: "Slate Blue", hex: "#587188" },
    ],
    fileKind: "DXF",
  },
  {
    id: "ti_gr5",
    name: "Grade 5 Titanium",
    process: "sheet",
    processes: ["sheet", "cnc"],
    densityGPerCm3: 4.43,
    minWallMm: 0.6,
    maxWallMm: 4,
    maxSizeMm: 600,
    costPerCm3: 1.8,
    setupFee: 36,
    finishFee: 14,
    leadTime: "8 to 12 business days",
    durability: "Grade 5 titanium, rust-proof and strong for its weight.",
    colors: [
      { name: "Raw Finish", hex: "#B9B3AA" },
      { name: "Matte Black", hex: "#383E46" },
      { name: "Bronze", hex: "#9A7C58" },
    ],
    fileKind: "DXF",
  },
  {
    id: "birch_plywood",
    name: "Baltic Birch",
    process: "cnc",
    processes: ["cnc"],
    densityGPerCm3: 0.68,
    minWallMm: 6,
    maxWallMm: 24,
    maxSizeMm: 1400,
    costPerCm3: 0.012,
    setupFee: 28,
    finishFee: 16,
    leadTime: "5 to 8 business days",
    durability: "Baltic birch plywood with a durable outdoor finish.",
    colors: [
      { name: "Natural Birch", hex: "#D9B27C" },
      { name: "Walnut Stain", hex: "#7A5538" },
      { name: "Charcoal Stain", hex: "#3F3E3C" },
      { name: "Sage Wash", hex: "#7E8F7B" },
    ],
    fileKind: "STL",
  },
  {
    id: "hdpe",
    name: "Rotomolded HDPE",
    process: "mold",
    processes: ["mold"],
    densityGPerCm3: 0.95,
    minWallMm: 6,
    maxWallMm: 48,
    maxSizeMm: 1500,
    costPerCm3: 0.02,
    setupFee: 42,
    finishFee: 12,
    leadTime: "7 to 10 business days",
    durability: "Rotomolded HDPE with thick insulated walls and UV stability.",
    colors: [
      { name: "Desert Tan", hex: "#D5C3A5" },
      { name: "Charcoal", hex: "#3A4048" },
      { name: "Glacier White", hex: "#EAECEF" },
      { name: "Alpine Blue", hex: "#3B6E8C" },
      { name: "Sage Green", hex: "#5F7865" },
      { name: "Burnt Orange", hex: "#C8643B" },
    ],
    fileKind: "STL",
  },
  {
    id: "ultra_200x",
    name: "Ultra 200X",
    process: "sew",
    processes: ["sew"],
    densityGPerCm3: 0.42,
    minWallMm: 0.4,
    maxWallMm: 4,
    maxSizeMm: 1600,
    costPerCm3: 0.55,
    setupFee: 24,
    finishFee: 10,
    leadTime: "7 to 10 business days",
    durability: "Ultra 200X waterproof UHMWPE laminate, ultralight and abrasion resistant.",
    colors: [
      { name: "Forest Teal", hex: "#2C756C" },
      { name: "Slate Black", hex: "#353B43" },
      { name: "Coyote Tan", hex: "#B49263" },
      { name: "Olive Drab", hex: "#4E5D46" },
      { name: "Terracotta", hex: "#B85A3A" },
      { name: "Navy", hex: "#2A4362" },
    ],
    fileKind: "DXF",
  },
  {
    id: "xpac_vx21",
    name: "X-Pac VX21",
    process: "sew",
    processes: ["sew"],
    densityGPerCm3: 0.48,
    minWallMm: 0.5,
    maxWallMm: 4,
    maxSizeMm: 1600,
    costPerCm3: 0.48,
    setupFee: 24,
    finishFee: 10,
    leadTime: "7 to 10 business days",
    durability: "X-Pac VX21 waterproof laminate that holds a crisp shape.",
    colors: [
      { name: "Slate Black", hex: "#353B43" },
      { name: "Coyote Tan", hex: "#B49263" },
      { name: "Forest Teal", hex: "#2C756C" },
      { name: "Navy", hex: "#2A4362" },
    ],
    fileKind: "DXF",
  },
  {
    id: "cordura_1000d",
    name: "1000D Cordura",
    process: "sew",
    processes: ["sew"],
    densityGPerCm3: 0.52,
    minWallMm: 0.7,
    maxWallMm: 5,
    maxSizeMm: 1600,
    costPerCm3: 0.28,
    setupFee: 22,
    finishFee: 8,
    leadTime: "7 to 10 business days",
    durability: "1000D Cordura ballistic nylon built for grit and heavy loads.",
    colors: [
      { name: "Coyote Tan", hex: "#B49263" },
      { name: "Slate Black", hex: "#353B43" },
      { name: "Olive Drab", hex: "#4E5D46" },
      { name: "Navy", hex: "#2A4362" },
    ],
    fileKind: "DXF",
  },
  {
    id: "waxed_canvas",
    name: "Waxed Canvas",
    process: "sew",
    processes: ["sew"],
    densityGPerCm3: 0.58,
    minWallMm: 0.8,
    maxWallMm: 5,
    maxSizeMm: 1600,
    costPerCm3: 0.22,
    setupFee: 22,
    finishFee: 8,
    leadTime: "7 to 10 business days",
    durability: "Waxed canvas that sheds light rain and develops a field patina.",
    colors: [
      { name: "Olive Drab", hex: "#4E5D46" },
      { name: "Coyote Tan", hex: "#B49263" },
      { name: "Forest Teal", hex: "#2C756C" },
      { name: "Terracotta", hex: "#B85A3A" },
    ],
    fileKind: "DXF",
  },
];

export const MATERIAL_MAP: Record<MaterialId, MaterialSpec> = MATERIALS.reduce(
  (acc, material) => {
    acc[material.id] = material;
    return acc;
  },
  {} as Record<MaterialId, MaterialSpec>,
);

export function isMaterialId(value: string): value is MaterialId {
  return Object.hasOwn(MATERIAL_MAP, value);
}

export function materialsForProcess(process: ProcessId): MaterialSpec[] {
  return MATERIALS.filter((material) => material.processes.includes(process));
}

export type MaterialFamily = "print" | "metal" | "wood" | "mold" | "sew";

export function materialFamily(id: MaterialId): MaterialFamily {
  if (id === "alu_5052" || id === "ti_gr5") return "metal";
  if (id === "sls_nylon" || id === "tpu") return "print";
  if (id === "birch_plywood") return "wood";
  if (id === "hdpe") return "mold";
  return "sew";
}

export function materialsForRecipe(recipe: {
  material: MaterialId;
  process: ProcessId;
  materials?: MaterialId[];
}): MaterialSpec[] {
  const family = materialFamily(recipe.material);
  const designed = MATERIAL_MAP[recipe.material];
  const compatible = MATERIALS.filter((material) => {
    if (materialFamily(material.id) !== family) return false;
    if (material.id === recipe.material) return true;
    return material.processes.some((process) => designed.processes.includes(process) || process === recipe.process);
  });
  const requested = (recipe.materials ?? []).filter((id) => compatible.some((material) => material.id === id));
  if (requested.length === 0) return compatible;
  const allowed = new Set<MaterialId>(requested);
  allowed.add(recipe.material);
  const narrowed = compatible.filter((material) => allowed.has(material.id));
  return narrowed.length > 0 ? narrowed : compatible;
}

export function defaultMaterialForProcess(process: ProcessId): MaterialSpec {
  return materialsForProcess(process)[0] ?? MATERIAL_MAP.sls_nylon;
}

export function colorsForMaterial(id: MaterialId): ColorSpec[] {
  return MATERIAL_MAP[id]?.colors ?? MATERIAL_MAP.sls_nylon.colors;
}

const MATERIAL_PHRASES: Record<MaterialId, string[]> = {
  sls_nylon: ["Matte Nylon", "PA12 nylon", "nylon"],
  tpu: ["Flexible TPU", "TPU"],
  alu_5052: ["Brushed Aluminum", "5052 aluminum", "aluminum", "aluminium"],
  ti_gr5: ["Grade 5 Titanium", "Grade 5 titanium", "titanium"],
  birch_plywood: ["Baltic Birch", "birch plywood", "birch"],
  hdpe: ["Rotomolded HDPE", "HDPE"],
  ultra_200x: ["Ultra 200X"],
  xpac_vx21: ["X-Pac VX21", "X-Pac"],
  cordura_1000d: ["1000D Cordura", "Cordura"],
  waxed_canvas: ["Waxed canvas", "waxed canvas"],
};

function replacePhrase(text: string, from: string, to: string): string {
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(escaped, "gi"), to);
}

export function retargetMaterialCopy(text: string, fromId: MaterialId, toId: MaterialId): string {
  if (!text || fromId === toId) return text;
  const replacement = MATERIAL_MAP[toId]?.name ?? text;
  const phrases = [...(MATERIAL_PHRASES[fromId] ?? [])].sort((a, b) => b.length - a.length);
  return phrases.reduce((next, phrase) => replacePhrase(next, phrase, replacement), text);
}
