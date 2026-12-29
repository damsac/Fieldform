export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Axis = "x" | "y" | "z";
export type Face = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";

export type ProcessId = "print" | "cnc" | "sheet" | "mold" | "sew";

export type MaterialId =
  | "sls_nylon"
  | "tpu"
  | "alu_5052"
  | "ti_gr5"
  | "birch_plywood"
  | "hdpe"
  | "ultra_200x"
  | "xpac_vx21"
  | "cordura_1000d"
  | "waxed_canvas";

export interface ColorSpec {
  name: string;
  hex: string;
}

export interface HoleSpec {
  at: Vec2;
  diameter?: number;
  length?: number;
  width?: number;
}

export type AdditiveOp =
  | {
      op: "box";
      size: Vec3;
      at?: Vec3;
      rotate?: Vec3;
      round?: number;
    }
  | {
      op: "hollowBox";
      size: Vec3;
      wall: number;
      at?: Vec3;
      rotate?: Vec3;
      round?: number;
      open?: Face | "none";
    }
  | {
      op: "cylinder";
      radius: number;
      height: number;
      at?: Vec3;
      axis?: Axis;
      rotate?: Vec3;
      radiusTop?: number;
    }
  | { op: "sphere"; radius: number; at?: Vec3 }
  | {
      op: "extrude";
      profile: Vec2[];
      height: number;
      at?: Vec3;
      rotate?: Vec3;
      holes?: Vec2[][];
    }
  | {
      op: "revolve";
      profile: Vec2[];
      at?: Vec3;
      rotate?: Vec3;
      degrees?: number;
    }
  | { op: "tube"; path: Vec3[]; radius: number }
  | {
      op: "panel";
      size?: Vec2;
      thickness: number;
      at?: Vec3;
      rotate?: Vec3;
      outline?: Vec2[];
      holes?: HoleSpec[];
    }
  | {
      op: "fold";
      size: Vec2;
      thickness: number;
      angleDeg: number;
      at?: Vec3;
      axis?: Axis;
    }
  | {
      op: "curve";
      profile: Vec2[];
      path: Vec3[];
    }
  | {
      op: "curvedArm";
      length: number;
      width: number;
      thickness: number;
      rise?: number;
      at?: Vec3;
      rotate?: Vec3;
    }
  | {
      op: "hinge";
      length: number;
      radius?: number;
      at?: Vec3;
      axis?: Axis;
    }
  | {
      op: "drawer";
      size: Vec3;
      at?: Vec3;
      pullOut?: number;
      wall?: number;
    }
  | { op: "handle"; size?: Vec3; at?: Vec3; rotate?: Vec3 }
  | { op: "latch"; at?: Vec3; size?: Vec3 }
  | { op: "strap"; path: Vec3[]; width: number; thickness?: number }
  | { op: "pocket"; size: Vec3; at?: Vec3 }
  | { op: "rollTop"; size: Vec3; at?: Vec3 }
  | {
      op: "engrave";
      motif?: string;
      face?: Face;
      at?: Vec3;
      size?: Vec2;
      depth?: number;
      profile?: Vec2[];
    };

export type CutOp =
  | { op: "hole"; diameter: number; depth?: number; at: Vec3; axis?: Axis }
  | {
      op: "slot";
      length: number;
      width: number;
      depth?: number;
      at: Vec3;
      axis?: Axis;
      rotateDeg?: number;
    }
  | { op: "cut"; solid: AdditiveOp };

export interface RecipePart {
  id: string;
  name: string;
  color?: ColorSpec;
  material?: MaterialId;
  solids: AdditiveOp[];
  cuts?: CutOp[];
}

export interface GeometryRecipe {
  version: 1;
  title: string;
  summary: string;
  sourcePrompt: string;
  process: ProcessId;
  material: MaterialId;
  materials?: MaterialId[];
  color: ColorSpec;
  wallMm: number;
  parts: RecipePart[];
  features: string[];
  highlights: string[];
  howItWorks: string;
  durability: string;
  exportKind: "STL" | "DXF";
}

export interface Triangle {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  partId: string;
  partName: string;
  colorHex: string;
}

export interface BuiltMesh {
  triangles: Triangle[];
  volumeMm3: number;
  bounds: { min: Vec3; max: Vec3 };
  parts: { id: string; name: string }[];
}

export interface DfmCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface ManufacturingReport {
  ok: boolean;
  checks: DfmCheck[];
  adjustments: string[];
  closestNote: string | null;
}

export interface Quote {
  unitPrice: number;
  quantity: number;
  discountPct: number;
  shipping: number;
  total: number;
  leadTime: string;
}

export interface DesignResult {
  recipe: GeometryRecipe;
  mesh: BuiltMesh;
  manufacturing: ManufacturingReport;
  quote: Quote;
  weightGrams: number;
  dimensionsMm: { length: number; width: number; height: number };
  fileName: string;
  fileKind: "STL" | "DXF";
  fileText: string;
  requestedRecipe?: GeometryRecipe;
  modelUsed: boolean;
}
