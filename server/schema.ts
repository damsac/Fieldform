const numberArray = {
  type: "array",
  items: { type: "number" },
} as const;

const solid = {
  type: "object",
  additionalProperties: false,
  required: ["o"],
  properties: {
    o: { type: "string" },
    sz: numberArray,
    at: numberArray,
    rot: numberArray,
    r: { type: "number" },
    wall: { type: "number" },
    open: { type: "string" },
    rad: { type: "number" },
    rt: { type: "number" },
    ht: { type: "number" },
    ax: { type: "string" },
    pr: { type: "array", items: numberArray },
    holes: { type: "array" },
    deg: { type: "number" },
    path: { type: "array", items: numberArray },
    th: { type: "number" },
    out: { type: "array", items: numberArray },
    ang: { type: "number" },
    len: { type: "number" },
    wid: { type: "number" },
    rise: { type: "number" },
    pull: { type: "number" },
    mot: { type: "string" },
    face: { type: "string" },
    dep: { type: "number" },
    solid: { type: "object" },
  },
} as const;

const recipe = {
  type: "object",
  additionalProperties: false,
  required: ["t", "p", "m", "parts"],
  properties: {
    t: { type: "string" },
    s: { type: "string" },
    p: { type: "string" },
    m: { type: "string" },
    mats: { type: "array", items: { type: "string" } },
    c: { type: "array", items: { type: "string" } },
    w: { type: "number" },
    parts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "n", "solids"],
        properties: {
          id: { type: "string" },
          n: { type: "string" },
          solids: { type: "array", items: solid },
          cuts: { type: "array", items: solid },
        },
      },
    },
  },
} as const;

export const DESIGN_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ok", "r"],
  properties: {
    ok: { type: "boolean" },
    note: { type: "string" },
    r: recipe,
    c: { anyOf: [{ type: "null" }, recipe] },
  },
} as const;
