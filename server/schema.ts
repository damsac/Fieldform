const numberArray = {
  type: "array",
  items: { type: "number" },
} as const;

const color = {
  type: "object",
  additionalProperties: false,
  required: ["name", "hex"],
  properties: {
    name: { type: "string" },
    hex: { type: "string" },
  },
} as const;

const solid = {
  type: "object",
  additionalProperties: false,
  required: ["op"],
  properties: {
    op: { type: "string" },
    size: numberArray,
    at: numberArray,
    rotate: numberArray,
    round: { type: "number" },
    wall: { type: "number" },
    open: { type: "string" },
    radius: { type: "number" },
    radiusTop: { type: "number" },
    height: { type: "number" },
    axis: { type: "string" },
    profile: { type: "array", items: numberArray },
    holes: {
      type: "array",
      items: {
        anyOf: [
          { type: "array", items: numberArray },
          {
            type: "object",
            additionalProperties: false,
            properties: {
              at: numberArray,
              diameter: { type: "number" },
              length: { type: "number" },
              width: { type: "number" },
            },
          },
        ],
      },
    },
    degrees: { type: "number" },
    path: { type: "array", items: numberArray },
    thickness: { type: "number" },
    outline: { type: "array", items: numberArray },
    angleDeg: { type: "number" },
    length: { type: "number" },
    width: { type: "number" },
    rise: { type: "number" },
    pullOut: { type: "number" },
    motif: { type: "string" },
    face: { type: "string" },
    depth: { type: "number" },
  },
} as const;

const cut = {
  type: "object",
  additionalProperties: false,
  required: ["op"],
  properties: {
    op: { type: "string" },
    diameter: { type: "number" },
    depth: { type: "number" },
    at: numberArray,
    axis: { type: "string" },
    length: { type: "number" },
    width: { type: "number" },
    rotateDeg: { type: "number" },
    solid,
  },
} as const;

const recipe = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "summary",
    "process",
    "material",
    "color",
    "wallMm",
    "parts",
    "features",
    "highlights",
    "howItWorks",
    "durability",
  ],
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    process: { type: "string" },
    material: { type: "string" },
    materials: { type: "array", items: { type: "string" } },
    color,
    wallMm: { type: "number" },
    parts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "name", "solids"],
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          color,
          material: { type: "string" },
          solids: { type: "array", items: solid },
          cuts: { type: "array", items: cut },
        },
      },
    },
    features: { type: "array", items: { type: "string" } },
    highlights: { type: "array", items: { type: "string" } },
    howItWorks: { type: "string" },
    durability: { type: "string" },
  },
} as const;

export const DESIGN_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["manufacturable", "manufacturingNotes", "recipe", "closestBuildable"],
  properties: {
    manufacturable: { type: "boolean" },
    manufacturingNotes: { type: "string" },
    recipe,
    closestBuildable: {
      anyOf: [{ type: "null" }, recipe],
    },
  },
} as const;
