import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { loadManifold } from "./manifold.js";
import type {
  AdditiveOp,
  Axis,
  BuiltMesh,
  CutOp,
  Face,
  GeometryRecipe,
  HoleSpec,
  RecipePart,
  Triangle,
  Vec2,
  Vec3,
} from "./types.js";

const QUALITY = { minAngle: 12, minEdgeLength: 1.2 };

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function shadeHex(hex: string, factor: number): string {
  const raw = hex.replace("#", "");
  const n = parseInt(raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw, 16);
  const ch = (shift: number) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * factor)));
  return "#" + [ch(16), ch(8), ch(0)].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function atOf(op: { at?: Vec3 }): Vec3 {
  return op.at ?? [0, 0, 0];
}

function applyPose(solid: Manifold, at?: Vec3, rotate?: Vec3): Manifold {
  let out = solid;
  if (rotate && (rotate[0] || rotate[1] || rotate[2])) {
    out = out.rotate(rotate);
  }
  if (at && (at[0] || at[1] || at[2])) {
    out = out.translate(at);
  }
  return out;
}

function axisRotate(axis: Axis): Vec3 {
  if (axis === "x") return [0, 90, 0];
  if (axis === "y") return [90, 0, 0];
  return [0, 0, 0];
}

function roundedRect(wasm: ManifoldToplevel, w: number, h: number, r: number): CrossSection {
  const radius = clamp(r, 0, Math.min(w, h) / 2 - 0.2);
  if (radius < 0.4) return wasm.CrossSection.square([w, h], true);
  const inner = wasm.CrossSection.square([Math.max(0.4, w - 2 * radius), Math.max(0.4, h - 2 * radius)], true);
  return inner.offset(radius, "Round", 2, 24);
}

function circle(wasm: ManifoldToplevel, radius: number): CrossSection {
  return wasm.CrossSection.circle(Math.max(0.4, radius), QUALITY);
}

function signedArea(pts: Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

function orient(pts: Vec2[], ccw: boolean): Vec2[] {
  const area = signedArea(pts);
  if ((ccw && area < 0) || (!ccw && area > 0)) return [...pts].reverse();
  return pts;
}

function polygon(wasm: ManifoldToplevel, pts: Vec2[], holes: Vec2[][] = []): CrossSection {
  const contours = [orient(pts, true), ...holes.map((hole) => orient(hole, false))];
  return new wasm.CrossSection(contours);
}

function extrudeProfile(wasm: ManifoldToplevel, pts: Vec2[], height: number, holes: Vec2[][] = []): Manifold {
  return polygon(wasm, pts, holes).extrude(Math.max(0.4, height), 0, 0, 1, true);
}

function edgeRound(size: Vec3, requested: number): number {
  if (requested > 0.4) return requested;
  const shortest = Math.min(size[0], size[1], size[2]);
  if (shortest < 8) return 0;
  return Math.min(2.4, Math.max(0.9, shortest * 0.04));
}

function boxSolid(wasm: ManifoldToplevel, size: Vec3, round = 0): Manifold {
  const [sx, sy, sz] = size.map((n) => Math.max(0.4, Math.abs(n))) as Vec3;
  const radius = edgeRound([sx, sy, sz], round);
  if (radius > 0.4) {
    return roundedRect(wasm, sx, sy, radius).extrude(sz, 0, 0, 1, true);
  }
  return wasm.Manifold.cube([sx, sy, sz], true);
}

function cylinderSolid(
  wasm: ManifoldToplevel,
  radius: number,
  height: number,
  axis: Axis,
  radiusTop?: number,
): Manifold {
  const cyl = wasm.Manifold.cylinder(
    Math.max(0.4, height),
    Math.max(0.2, radius),
    Math.max(0.0, radiusTop ?? radius),
    QUALITY,
    true,
  );
  return cyl.rotate(axisRotate(axis));
}

function slotProfile(length: number, width: number): Vec2[] {
  const r = Math.max(0.5, width / 2);
  const half = Math.max(0, length / 2 - r);
  const pts: Vec2[] = [];
  const seg = 8;
  for (let i = 0; i <= seg; i++) {
    const a = -Math.PI / 2 + (i / seg) * Math.PI;
    pts.push([half + Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let i = 0; i <= seg; i++) {
    const a = Math.PI / 2 + (i / seg) * Math.PI;
    pts.push([-half + Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

function holeRing(hole: HoleSpec): Vec2[] {
  if (hole.length && hole.width) {
    return slotProfile(hole.length, hole.width).map((pt) => [pt[0] + hole.at[0], pt[1] + hole.at[1]]);
  }
  const r = Math.max(0.6, (hole.diameter ?? 6) / 2);
  const pts: Vec2[] = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    pts.push([hole.at[0] + Math.cos(a) * r, hole.at[1] + Math.sin(a) * r]);
  }
  return pts;
}

function mountainProfile(width: number, height: number): Vec2[] {
  const w = width;
  const h = height;
  return [
    [-w / 2, -h / 2],
    [-w / 2, -h * 0.18],
    [-w * 0.38, h * 0.08],
    [-w * 0.28, -h * 0.05],
    [-w * 0.12, h * 0.42],
    [0, h * 0.08],
    [w * 0.14, h * 0.5],
    [w * 0.28, h * 0.12],
    [w * 0.4, h * 0.28],
    [w / 2, -h * 0.16],
    [w / 2, -h / 2],
  ];
}

function wavesProfile(width: number, height: number): Vec2[] {
  const pts: Vec2[] = [[-width / 2, -height / 2]];
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const x = -width / 2 + (width * i) / steps;
    const y = Math.sin((i / steps) * Math.PI * 4) * height * 0.28;
    pts.push([x, y]);
  }
  pts.push([width / 2, -height / 2]);
  return pts;
}

function pinesProfile(width: number, height: number): Vec2[] {
  const pts: Vec2[] = [[-width / 2, -height / 2]];
  const trees = 5;
  for (let i = 0; i < trees; i++) {
    const cx = -width / 2 + ((i + 0.5) * width) / trees;
    const tw = width / trees;
    pts.push([cx - tw * 0.42, -height * 0.18]);
    pts.push([cx, height * 0.42]);
    pts.push([cx + tw * 0.42, -height * 0.18]);
  }
  pts.push([width / 2, -height / 2]);
  return pts;
}

function motifProfile(motif: string, size: Vec2, custom?: Vec2[]): Vec2[] {
  if (custom && custom.length >= 3) return custom;
  const key = motif.toLowerCase();
  if (key.includes("wave")) return wavesProfile(size[0], size[1]);
  if (key.includes("pine") || key.includes("tree")) return pinesProfile(size[0], size[1]);
  return mountainProfile(size[0], size[1]);
}

function placeOnFace(solid: Manifold, face: Face, at: Vec3): Manifold {
  if (face === "+z") return solid.translate(at);
  if (face === "-z") return solid.rotate([180, 0, 0]).translate(at);
  if (face === "+y") return solid.rotate([90, 0, 0]).translate(at);
  if (face === "-y") return solid.rotate([-90, 0, 0]).translate(at);
  if (face === "+x") return solid.rotate([0, 90, 0]).translate(at);
  return solid.rotate([0, -90, 0]).translate(at);
}

function tubeAlong(wasm: ManifoldToplevel, path: Vec3[], radius: number): Manifold | null {
  const pieces: Manifold[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.4) continue;
    const cyl = wasm.Manifold.cylinder(len, radius, radius, QUALITY, true);
    const yaw = (Math.atan2(dy, dx) * 180) / Math.PI;
    const pitch = (Math.asin(clamp(dz / len, -1, 1)) * 180) / Math.PI;
    const placed = cyl.rotate([0, 90 - pitch, yaw]).translate([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);
    pieces.push(placed);
    pieces.push(wasm.Manifold.sphere(radius, QUALITY).translate(a));
  }
  const last = path[path.length - 1];
  pieces.push(wasm.Manifold.sphere(radius, QUALITY).translate(last));
  if (pieces.length === 0) return null;
  return wasm.Manifold.union(pieces);
}

function curvedArmSolid(
  wasm: ManifoldToplevel,
  length: number,
  width: number,
  thickness: number,
  rise: number,
): Manifold {
  const segs = 14;
  const top: Vec2[] = [];
  const bot: Vec2[] = [];
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const y = f * length;
    const lift = Math.pow(f, 1.7) * rise;
    const taper = thickness * (1 - f * 0.28);
    top.push([y, lift + taper * 0.5]);
    bot.push([y, lift - taper * 0.5]);
  }
  const tip = top[top.length - 1];
  top.push([tip[0] + 8, tip[1] + 16]);
  top.push([tip[0] + 14, tip[1] + 10]);
  const profile = [...top, ...bot.reverse()];
  const solid = extrudeProfile(wasm, profile, width);
  return solid.rotate([90, 0, 90]);
}

function drawerSolid(wasm: ManifoldToplevel, size: Vec3, pullOut: number, wall: number): Manifold {
  const [sx, sy, sz] = size;
  const w = clamp(wall, 2, Math.min(sx, sy, sz) * 0.3);
  const outer = boxSolid(wasm, [sx, sy, sz]);
  const inner = boxSolid(wasm, [Math.max(2, sx - 2 * w), Math.max(2, sy - w), Math.max(2, sz - w)]).translate([
    0,
    w / 2,
    w / 2,
  ]);
  const body = outer.subtract(inner);
  const face = boxSolid(wasm, [sx + 10, Math.max(10, w + 4), sz + 8]).translate([0, sy / 2 + pullOut * 0.02, 0]);
  const pull = boxSolid(wasm, [Math.min(sx * 0.4, 120), 10, 14]).translate([0, sy / 2 + 10, sz * 0.12]);
  return wasm.Manifold.union([body.translate([0, pullOut, 0]), face.translate([0, pullOut, 0]), pull.translate([0, pullOut, 0])]);
}

function additiveSolid(wasm: ManifoldToplevel, op: AdditiveOp): Manifold | null {
  switch (op.op) {
    case "box":
      return applyPose(boxSolid(wasm, op.size, op.round ?? 0), op.at, op.rotate);
    case "hollowBox": {
      const size = op.size.map((n) => Math.max(2, Math.abs(n))) as Vec3;
      const wall = clamp(op.wall, 0.6, Math.min(...size) * 0.45);
      const outer = boxSolid(wasm, size, op.round ?? 0);
      const open = op.open ?? "none";
      const inset: Vec3 = [size[0] - 2 * wall, size[1] - 2 * wall, size[2] - 2 * wall];
      let inner = boxSolid(wasm, [Math.max(0.8, inset[0]), Math.max(0.8, inset[1]), Math.max(0.8, inset[2])]);
      if (open === "+z") inner = inner.translate([0, 0, wall]);
      else if (open === "-z") inner = inner.translate([0, 0, -wall]);
      else if (open === "+y") inner = inner.translate([0, wall, 0]);
      else if (open === "-y") inner = inner.translate([0, -wall, 0]);
      else if (open === "+x") inner = inner.translate([wall, 0, 0]);
      else if (open === "-x") inner = inner.translate([-wall, 0, 0]);
      return applyPose(outer.subtract(inner), op.at, op.rotate);
    }
    case "cylinder":
      return applyPose(cylinderSolid(wasm, op.radius, op.height, op.axis ?? "z", op.radiusTop), op.at, op.rotate);
    case "sphere":
      return applyPose(wasm.Manifold.sphere(Math.max(0.6, op.radius), QUALITY), op.at);
    case "extrude":
      return applyPose(extrudeProfile(wasm, op.profile, op.height, op.holes ?? []), op.at, op.rotate);
    case "revolve": {
      const cs = polygon(wasm, op.profile);
      return applyPose(cs.revolve(QUALITY, op.degrees ?? 360), op.at, op.rotate);
    }
    case "tube":
      return tubeAlong(wasm, op.path, op.radius);
    case "panel": {
      const outline =
        op.outline && op.outline.length >= 3
          ? op.outline
          : ([
              [-(op.size?.[0] ?? 80) / 2, -(op.size?.[1] ?? 40) / 2],
              [(op.size?.[0] ?? 80) / 2, -(op.size?.[1] ?? 40) / 2],
              [(op.size?.[0] ?? 80) / 2, (op.size?.[1] ?? 40) / 2],
              [-(op.size?.[0] ?? 80) / 2, (op.size?.[1] ?? 40) / 2],
            ] as Vec2[]);
      const holes = (op.holes ?? []).map(holeRing);
      return applyPose(extrudeProfile(wasm, outline, op.thickness, holes), op.at, op.rotate);
    }
    case "fold": {
      const [w, h] = op.size;
      const t = op.thickness;
      const a = boxSolid(wasm, [w, h, t]);
      const b = boxSolid(wasm, [w, h, t])
        .translate([0, h / 2, 0])
        .rotate([op.angleDeg, 0, 0])
        .translate([0, h / 2, 0]);
      const hinge = cylinderSolid(wasm, Math.max(2, t * 0.7), w, "x").translate([0, h / 2, 0]);
      return applyPose(wasm.Manifold.union([a, b, hinge]), op.at);
    }
    case "curve": {
      const pieces: Manifold[] = [];
      for (const point of op.path) {
        pieces.push(extrudeProfile(wasm, op.profile, 2).translate(point));
      }
      if (pieces.length === 0) return null;
      return wasm.Manifold.union(pieces).hull();
    }
    case "curvedArm":
      return applyPose(curvedArmSolid(wasm, op.length, op.width, op.thickness, op.rise ?? 36), op.at, op.rotate);
    case "hinge":
      return applyPose(cylinderSolid(wasm, op.radius ?? 5, op.length, op.axis ?? "x"), op.at);
    case "drawer":
      return applyPose(drawerSolid(wasm, op.size, op.pullOut ?? 90, op.wall ?? 8), op.at);
    case "handle": {
      const size = op.size ?? [90, 16, 18];
      const bar = boxSolid(wasm, size, 3);
      const left = boxSolid(wasm, [10, size[1] + 6, size[2] + 4]).translate([-size[0] / 2 + 8, 0, -4]);
      const right = boxSolid(wasm, [10, size[1] + 6, size[2] + 4]).translate([size[0] / 2 - 8, 0, -4]);
      return applyPose(wasm.Manifold.union([bar, left, right]), op.at, op.rotate);
    }
    case "latch": {
      const size = op.size ?? [28, 12, 70];
      const strap = boxSolid(wasm, [size[0] * 0.45, size[1], size[2]]);
      const tee = boxSolid(wasm, [size[0], size[1] + 4, 14]).translate([0, 2, -size[2] / 2 + 10]);
      return applyPose(wasm.Manifold.union([strap, tee]), op.at);
    }
    case "strap": {
      const path = op.path;
      const pieces: Manifold[] = [];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const dz = b[2] - a[2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 0.4) continue;
        const slab = boxSolid(wasm, [len, op.width, op.thickness ?? 3]);
        const yaw = (Math.atan2(dy, dx) * 180) / Math.PI;
        const pitch = (Math.asin(clamp(dz / len, -1, 1)) * 180) / Math.PI;
        pieces.push(slab.rotate([0, -pitch, yaw]).translate([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]));
      }
      if (pieces.length === 0) return null;
      return wasm.Manifold.union(pieces);
    }
    case "pocket": {
      const size = op.size;
      return applyPose(boxSolid(wasm, size, 4), op.at);
    }
    case "rollTop": {
      const [sx, sy, sz] = op.size;
      const collar = boxSolid(wasm, [sx, sy, sz], 6);
      const roll = cylinderSolid(wasm, Math.max(8, sz * 0.35), sx * 0.92, "x").translate([0, 0, sz * 0.35]);
      return applyPose(wasm.Manifold.union([collar, roll]), op.at);
    }
    case "engrave": {
      const size = op.size ?? [180, 70];
      const depth = Math.max(op.depth ?? 3, 3.6);
      const profile = motifProfile(op.motif ?? "mountain", size, op.profile);
      const relief = extrudeProfile(wasm, profile, depth);
      return placeOnFace(relief, op.face ?? "+y", atOf(op));
    }
    default:
      return null;
  }
}

function cutSolid(wasm: ManifoldToplevel, cut: CutOp): Manifold | null {
  if (cut.op === "hole") {
    const depth = cut.depth ?? 40;
    return applyPose(cylinderSolid(wasm, cut.diameter / 2, depth + 1, cut.axis ?? "z"), cut.at);
  }
  if (cut.op === "slot") {
    const depth = cut.depth ?? 16;
    const profile = slotProfile(cut.length, cut.width);
    let solid = extrudeProfile(wasm, profile, depth + 1);
    if (cut.rotateDeg) solid = solid.rotate([0, 0, cut.rotateDeg]);
    const axis = cut.axis ?? "z";
    if (axis !== "z") solid = solid.rotate(axisRotate(axis));
    return solid.translate(cut.at);
  }
  return additiveSolid(wasm, cut.solid);
}

function unionAll(wasm: ManifoldToplevel, solids: Manifold[]): Manifold | null {
  if (solids.length === 0) return null;
  if (solids.length === 1) return solids[0];
  return wasm.Manifold.union(solids);
}

function meshFromManifold(
  solid: Manifold,
  part: RecipePart,
  colorHex: string,
): { triangles: Triangle[]; volume: number } {
  const mesh = solid.getMesh();
  const triangles: Triangle[] = [];
  const props = mesh.numProp;
  const verts = mesh.vertProperties;
  const read = (index: number): Vec3 => {
    const i = index * props;
    return [verts[i], verts[i + 1], verts[i + 2]];
  };
  for (let i = 0; i < mesh.triVerts.length; i += 3) {
    triangles.push({
      a: read(mesh.triVerts[i]),
      b: read(mesh.triVerts[i + 1]),
      c: read(mesh.triVerts[i + 2]),
      partId: part.id,
      partName: part.name,
      colorHex: part.color?.hex ?? colorHex,
    });
  }
  return { triangles, volume: Math.abs(solid.volume()) };
}

function emptyBounds(): { min: Vec3; max: Vec3 } {
  return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
}

function grow(bounds: { min: Vec3; max: Vec3 }, p: Vec3): void {
  bounds.min[0] = Math.min(bounds.min[0], p[0]);
  bounds.min[1] = Math.min(bounds.min[1], p[1]);
  bounds.min[2] = Math.min(bounds.min[2], p[2]);
  bounds.max[0] = Math.max(bounds.max[0], p[0]);
  bounds.max[1] = Math.max(bounds.max[1], p[1]);
  bounds.max[2] = Math.max(bounds.max[2], p[2]);
}

export async function buildMesh(recipe: GeometryRecipe): Promise<BuiltMesh> {
  const wasm = await loadManifold();
  const triangles: Triangle[] = [];
  let volumeMm3 = 0;
  const bounds = emptyBounds();
  const parts: { id: string; name: string }[] = [];

  for (const part of recipe.parts) {
    const additives: Manifold[] = [];
    for (const op of part.solids) {
      try {
        const solid = additiveSolid(wasm, op);
        if (solid) additives.push(solid);
      } catch {
        // Skip a single bad solid so the rest of the part can still build.
      }
    }
    let body = unionAll(wasm, additives);
    if (!body) continue;
    for (const cut of part.cuts ?? []) {
      try {
        const cutter = cutSolid(wasm, cut);
        if (cutter) body = body.subtract(cutter);
      } catch {
        // Keep the uncut body if a cutter fails.
      }
    }
    const accent = /engrav|latch|handle|hinge|rail|hook/i.test(part.id + " " + part.name);
    const fallback = accent ? shadeHex(recipe.color.hex, 0.72) : recipe.color.hex;
    const meshed = meshFromManifold(body, part, fallback);
    if (meshed.triangles.length === 0) continue;
    triangles.push(...meshed.triangles);
    volumeMm3 += meshed.volume;
    parts.push({ id: part.id, name: part.name });
    for (const tri of meshed.triangles) {
      grow(bounds, tri.a);
      grow(bounds, tri.b);
      grow(bounds, tri.c);
    }
  }

  if (triangles.length === 0) {
    throw new Error("The recipe did not produce a mesh.");
  }

  return { triangles, volumeMm3, bounds, parts };
}

export function dimensionsOf(mesh: BuiltMesh): { length: number; width: number; height: number } {
  return {
    length: mesh.bounds.max[0] - mesh.bounds.min[0],
    width: mesh.bounds.max[1] - mesh.bounds.min[1],
    height: mesh.bounds.max[2] - mesh.bounds.min[2],
  };
}
