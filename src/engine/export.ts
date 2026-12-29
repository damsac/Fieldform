import { slugify } from "./validate.js";
import type { BuiltMesh, GeometryRecipe, Triangle, Vec2, Vec3 } from "./types.js";

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function triNormal(t: Triangle): Vec3 {
  const ux = t.b[0] - t.a[0];
  const uy = t.b[1] - t.a[1];
  const uz = t.b[2] - t.a[2];
  const vx = t.c[0] - t.a[0];
  const vy = t.c[1] - t.a[1];
  const vz = t.c[2] - t.a[2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

export function toStl(mesh: BuiltMesh, name: string): string {
  const lines: string[] = ["solid " + name];
  for (const t of mesh.triangles) {
    const n = triNormal(t);
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    lines.push(
      "  facet normal " + (n[0] / len).toExponential(6) + " " + (n[1] / len).toExponential(6) + " " + (n[2] / len).toExponential(6),
    );
    lines.push("    outer loop");
    for (const p of [t.a, t.b, t.c]) {
      lines.push("      vertex " + r3(p[0]) + " " + r3(p[1]) + " " + r3(p[2]));
    }
    lines.push("    endloop");
    lines.push("  endfacet");
  }
  lines.push("endsolid " + name);
  return lines.join("\n") + "\n";
}

type DxfLayer = "CUT" | "HOLES" | "BEND" | "SEAM" | "STITCH" | "LABEL";

class DxfDoc {
  shapes: { kind: "poly" | "circle" | "line" | "text"; layer: DxfLayer; pts?: Vec2[]; c?: Vec2; r?: number; text?: string; h?: number; closed?: boolean }[] =
    [];

  poly(pts: Vec2[], layer: DxfLayer = "CUT", closed = true): void {
    this.shapes.push({ kind: "poly", pts, layer, closed });
  }
  circle(c: Vec2, r: number, layer: DxfLayer = "HOLES"): void {
    this.shapes.push({ kind: "circle", c, r, layer });
  }
  line(a: Vec2, b: Vec2, layer: DxfLayer = "BEND"): void {
    this.shapes.push({ kind: "line", pts: [a, b], layer });
  }
  label(p: Vec2, text: string, h = 6): void {
    this.shapes.push({ kind: "text", c: p, text, h, layer: "LABEL" });
  }

  toDxf(): string {
    const L: string[] = [];
    const g = (code: number, val: string | number) => {
      L.push(String(code));
      L.push(typeof val === "number" ? String(r3(val)) : val);
    };
    const layers: [DxfLayer, number][] = [
      ["CUT", 7],
      ["HOLES", 5],
      ["BEND", 1],
      ["SEAM", 3],
      ["STITCH", 2],
      ["LABEL", 8],
    ];
    g(0, "SECTION");
    g(2, "HEADER");
    g(9, "$ACADVER");
    g(1, "AC1009");
    g(9, "$INSUNITS");
    g(70, 4);
    g(0, "ENDSEC");
    g(0, "SECTION");
    g(2, "TABLES");
    g(0, "TABLE");
    g(2, "LAYER");
    g(70, layers.length);
    for (const [name, color] of layers) {
      g(0, "LAYER");
      g(2, name);
      g(70, 0);
      g(62, color);
      g(6, "CONTINUOUS");
    }
    g(0, "ENDTAB");
    g(0, "ENDSEC");
    g(0, "SECTION");
    g(2, "ENTITIES");
    for (const s of this.shapes) {
      if (s.kind === "poly" && s.pts) {
        g(0, "POLYLINE");
        g(8, s.layer);
        g(66, 1);
        g(70, s.closed ? 1 : 0);
        g(10, 0);
        g(20, 0);
        g(30, 0);
        for (const p of s.pts) {
          g(0, "VERTEX");
          g(8, s.layer);
          g(10, p[0]);
          g(20, p[1]);
          g(30, 0);
        }
        g(0, "SEQEND");
        g(8, s.layer);
      } else if (s.kind === "circle" && s.c && s.r !== undefined) {
        g(0, "CIRCLE");
        g(8, s.layer);
        g(10, s.c[0]);
        g(20, s.c[1]);
        g(30, 0);
        g(40, s.r);
      } else if (s.kind === "line" && s.pts) {
        g(0, "LINE");
        g(8, s.layer);
        g(10, s.pts[0][0]);
        g(20, s.pts[0][1]);
        g(30, 0);
        g(11, s.pts[1][0]);
        g(21, s.pts[1][1]);
        g(31, 0);
      } else if (s.kind === "text" && s.c && s.text) {
        g(0, "TEXT");
        g(8, s.layer);
        g(10, s.c[0]);
        g(20, s.c[1]);
        g(30, 0);
        g(40, s.h ?? 6);
        g(1, s.text);
      }
    }
    g(0, "ENDSEC");
    g(0, "EOF");
    return L.join("\n") + "\n";
  }
}

function rect(x: number, y: number, w: number, h: number): Vec2[] {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

export function toDxf(recipe: GeometryRecipe, mesh: BuiltMesh): string {
  const doc = new DxfDoc();
  const sew = recipe.process === "sew";
  let cursorX = 0;
  let rowH = 0;
  const gap = 18;
  const maxRow = 1400;

  const place = (w: number, h: number): Vec2 => {
    if (cursorX > 0 && cursorX + w > maxRow) {
      cursorX = 0;
      rowH += gap;
    }
    const origin: Vec2 = [cursorX, rowH];
    cursorX += w + gap;
    rowH = Math.max(rowH, origin[1] + h);
    return origin;
  };

  for (const part of recipe.parts) {
    for (const solid of part.solids) {
      if (solid.op === "panel" || solid.op === "extrude" || solid.op === "fold" || solid.op === "box" || solid.op === "hollowBox") {
        let w = 80;
        let h = 40;
        let outline: Vec2[] | null = null;
        if (solid.op === "panel") {
          if (solid.outline && solid.outline.length >= 3) {
            outline = solid.outline;
            const xs = outline.map((p) => p[0]);
            const ys = outline.map((p) => p[1]);
            w = Math.max(...xs) - Math.min(...xs);
            h = Math.max(...ys) - Math.min(...ys);
          } else {
            w = solid.size?.[0] ?? 80;
            h = solid.size?.[1] ?? 40;
          }
        } else if (solid.op === "extrude") {
          outline = solid.profile;
          const xs = outline.map((p) => p[0]);
          const ys = outline.map((p) => p[1]);
          w = Math.max(...xs) - Math.min(...xs);
          h = Math.max(...ys) - Math.min(...ys);
        } else if (solid.op === "fold") {
          w = solid.size[0];
          h = solid.size[1] * 2 + 8;
        } else if (solid.op === "box" || solid.op === "hollowBox") {
          w = solid.size[0];
          h = solid.size[1];
        }
        const origin = place(w, h);
        if (outline) {
          const minX = Math.min(...outline.map((p) => p[0]));
          const minY = Math.min(...outline.map((p) => p[1]));
          doc.poly(
            outline.map((p) => [p[0] - minX + origin[0], p[1] - minY + origin[1]]),
            sew ? "SEAM" : "CUT",
          );
        } else if (solid.op === "fold") {
          doc.poly(rect(origin[0], origin[1], solid.size[0], solid.size[1]), sew ? "SEAM" : "CUT");
          doc.poly(rect(origin[0], origin[1] + solid.size[1] + 8, solid.size[0], solid.size[1]), sew ? "SEAM" : "CUT");
          doc.line([origin[0], origin[1] + solid.size[1] + 4], [origin[0] + solid.size[0], origin[1] + solid.size[1] + 4], "BEND");
        } else {
          doc.poly(rect(origin[0], origin[1], w, h), sew ? "SEAM" : "CUT");
        }
        if (solid.op === "panel") {
          for (const hole of solid.holes ?? []) {
            const cx = origin[0] + w / 2 + hole.at[0];
            const cy = origin[1] + h / 2 + hole.at[1];
            if (hole.diameter) doc.circle([cx, cy], hole.diameter / 2);
          }
        }
        if (solid.op === "extrude") {
          for (const ring of solid.holes ?? []) {
            const minX = Math.min(...solid.profile.map((p) => p[0]));
            const minY = Math.min(...solid.profile.map((p) => p[1]));
            doc.poly(
              ring.map((p) => [p[0] - minX + origin[0], p[1] - minY + origin[1]]),
              "HOLES",
            );
          }
        }
        doc.label([origin[0], origin[1] + h + 6], part.name.toUpperCase(), 5);
      }
    }
    for (const cut of part.cuts ?? []) {
      if (cut.op === "hole") {
        const origin = place(cut.diameter + 8, cut.diameter + 8);
        doc.circle([origin[0] + cut.diameter / 2 + 4, origin[1] + cut.diameter / 2 + 4], cut.diameter / 2);
      }
    }
  }

  if (doc.shapes.length === 0) {
    const w = Math.max(20, mesh.bounds.max[0] - mesh.bounds.min[0]);
    const h = Math.max(20, mesh.bounds.max[1] - mesh.bounds.min[1]);
    doc.poly(rect(0, 0, w, h), sew ? "SEAM" : "CUT");
    doc.label([4, h + 8], recipe.title.toUpperCase(), 6);
  } else {
    doc.label([0, -12], "FIELDFORM " + recipe.title.toUpperCase() + "  " + recipe.material, 7);
  }
  return doc.toDxf();
}

export function fileBaseName(recipe: GeometryRecipe): string {
  return "fieldform-" + slugify(recipe.title);
}

export function exportDesign(recipe: GeometryRecipe, mesh: BuiltMesh): { kind: "STL" | "DXF"; name: string; text: string } {
  const base = fileBaseName(recipe);
  if (recipe.exportKind === "DXF") {
    return { kind: "DXF", name: base + ".dxf", text: toDxf(recipe, mesh) };
  }
  return { kind: "STL", name: base + ".stl", text: toStl(mesh, base) };
}
