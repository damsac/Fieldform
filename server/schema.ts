const vec2 = {
  type: "array",
  items: { type: "number" },
  minItems: 2,
  maxItems: 2,
} as const;

const vec3 = {
  type: "array",
  items: { type: "number" },
  minItems: 3,
  maxItems: 3,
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
    size: {
      anyOf: [vec2, vec3],
    },
    at: vec3,
    rotate: vec3,
    round: { type: "number" },
    wall: { type: "number" },
    open: { type: "string" },
    radius: { type: "number" },
    radiusTop: { type: "number" },
    height: { type: "number" },
    axis: { type: "string" },
    profile: { type: "array", items: vec2 },
    holes: {
      type: "array",
      items: {
        anyOf: [
          { type: "array", items: vec2 },
          {
            type: "object",
            additionalProperties: false,
            properties: {
              at: vec2,
              diameter: { type: "number" },
              length: { type: "number" },
              width: { type: "number" },
            },
          },
        ],
      },
    },
    degrees: { type: "number" },
    path: { type: "array", items: vec3 },
    thickness: { type: "number" },
    outline: { type: "array", items: vec2 },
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
    at: vec3,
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
